from __future__ import annotations

from copy import deepcopy

from bson import ObjectId
from pymongo.errors import DuplicateKeyError


class FakeInsertResult:
    def __init__(self, inserted_id):
        self.inserted_id = inserted_id


class FakeCursor:
    def __init__(self, docs):
        self.docs = docs
    def sort(self, key, direction):
        reverse = direction == -1
        self.docs.sort(key=lambda d: d.get(key), reverse=reverse)
        return self
    def __iter__(self):
        return iter(self.docs)


class FakeSession:
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc, tb):
        return False
    def start_transaction(self):
        return None
    def commit_transaction(self):
        return None
    def abort_transaction(self):
        return None
    def end_session(self):
        return None
    def with_transaction(self, callback):
        # No real transaction semantics; used only for unit tests.
        return callback(self)


class FakeClient:
    def start_session(self):
        return FakeSession()


class FakeCollection:
    def __init__(self, name=''):
        self.name = name
        self.docs = []
    def create_index(self, *args, **kwargs):
        return None
    def _get_value(self, doc, key):
        current = doc
        for part in key.split('.'):
            if not isinstance(current, dict) or part not in current:
                return None
            current = current[part]
        return current
    def _match(self, doc, query):
        for k, v in query.items():
            if k == '$or':
                if not any(self._match(doc, cond) for cond in v):
                    return False
                continue
            value = self._get_value(doc, k)
            if isinstance(v, dict) and '$regex' in v:
                import re
                if not re.search(v['$regex'], value or '', re.I):
                    return False
                continue
            if value != v:
                return False
        return True
    def find_one(self, query, projection=None, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                return deepcopy(doc)
        return None
    def find(self, query, session=None):
        return FakeCursor([deepcopy(d) for d in self.docs if self._match(d, query)])
    def insert_one(self, doc, session=None):
        unique_account_request = self.name.endswith('_mutations')
        unique_firebase_request = self.name in ('bootstrap_requests', 'profile_update_requests', 'account_delete_requests')
        if unique_account_request or unique_firebase_request:
            for existing in self.docs:
                if unique_account_request and existing.get('account_uid') == doc.get('account_uid') and existing.get('request_id') == doc.get('request_id'):
                    raise DuplicateKeyError('dup')
                if unique_firebase_request and existing.get('firebase_uid') == doc.get('firebase_uid') and existing.get('request_id') == doc.get('request_id'):
                    raise DuplicateKeyError('dup')
        if self.name == 'business_profiles':
            for existing in self.docs:
                if existing.get('account_uid') == doc.get('account_uid'):
                    raise DuplicateKeyError('dup')
        if self.name == 'accounts':
            for existing in self.docs:
                if existing.get('firebase_uid') == doc.get('firebase_uid'):
                    raise DuplicateKeyError('dup')
        new = deepcopy(doc)
        if '_id' not in new:
            new['_id'] = ObjectId()
        self.docs.append(new)
        return FakeInsertResult(new['_id'])
    def update_one(self, query, update, upsert=False, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                for k,v in update.get('$set',{}).items(): doc[k]=v
                for k,v in update.get('$inc',{}).items(): doc[k]=doc.get(k,0)+v
                return type('R', (), {'matched_count':1,'modified_count':1})
        if upsert:
            new = {}
            for k,v in update.get('$setOnInsert',{}).items(): new[k]=v
            for k,v in query.items():
                if not isinstance(v, dict): new.setdefault(k,v)
            for k,v in update.get('$set',{}).items(): new[k]=v
            for k,v in update.get('$inc',{}).items(): new[k]=new.get(k,0)+v
            self.insert_one(new, session=session)
            return type('R', (), {'matched_count':0,'modified_count':0})
        return type('R', (), {'matched_count':0,'modified_count':0})
    def find_one_and_update(self, query, update, upsert=False, return_document=None, session=None):
        for doc in self.docs:
            if self._match(doc, query):
                for k,v in update.get('$set',{}).items(): doc[k]=v
                for k,v in update.get('$inc',{}).items(): doc[k]=doc.get(k,0)+v
                return deepcopy(doc)
        if upsert:
            new = {}
            for k,v in update.get('$setOnInsert',{}).items(): new[k]=v
            for k,v in query.items():
                if not isinstance(v, dict): new.setdefault(k,v)
            for k,v in update.get('$set',{}).items(): new[k]=v
            for k,v in update.get('$inc',{}).items(): new[k]=new.get(k,0)+v
            self.insert_one(new, session=session)
            return deepcopy(new)
        return None
    def delete_one(self, query, session=None):
        for i,doc in enumerate(self.docs):
            if self._match(doc, query):
                self.docs.pop(i)
                return type('R', (), {'deleted_count':1})
        return type('R', (), {'deleted_count':0})
    def delete_many(self, query, session=None):
        before=len(self.docs)
        self.docs=[d for d in self.docs if not self._match(d,query)]
        return type('R', (), {'deleted_count': before-len(self.docs)})


class FakeDB:
    def __init__(self):
        self.client = FakeClient()
        self.accounts = FakeCollection('accounts')
        self.business_profiles = FakeCollection('business_profiles')
        self.bootstrap_requests = FakeCollection('bootstrap_requests')
        self.profile_update_requests = FakeCollection('profile_update_requests')
        self.account_delete_requests = FakeCollection('account_delete_requests')
        self.clients = FakeCollection('clients')
        self.client_mutations = FakeCollection('client_mutations')
        self.quotations = FakeCollection('quotations')
        self.quotation_mutations = FakeCollection('quotation_mutations')
        self.quotation_sequences = FakeCollection('quotation_sequences')
        self.invoices = FakeCollection('invoices')
        self.invoice_mutations = FakeCollection('invoice_mutations')
        self.invoice_sequences = FakeCollection('invoice_sequences')
        self.invoice_audit_logs = FakeCollection('invoice_audit_logs')
        self.rate_limit_buckets = FakeCollection('rate_limit_buckets')
