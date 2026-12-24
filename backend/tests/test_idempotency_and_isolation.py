from __future__ import annotations

from copy import deepcopy

import pytest
from bson import ObjectId
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app.core.auth import get_verified_user
from app.db.mongodb import get_database
from app.main import app


from tests.fakes import FakeDB

def as_user(uid):
    def override():
        return {'uid': uid, 'email': f'{uid}@example.com'}
    return override


@pytest.fixture
def fake_db():
    db = FakeDB()
    # active accounts for u1/u2
    db.accounts.docs.append({'_id': ObjectId(), 'firebase_uid': 'u1', 'status': 'active'})
    db.accounts.docs.append({'_id': ObjectId(), 'firebase_uid': 'u2', 'status': 'active'})
    return db


@pytest.fixture
def client(fake_db):
    app.dependency_overrides[get_database] = lambda: fake_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


CLIENT = {"name":"Acme","phone":"9999999999","business_name":None,"email":None,"gstin":None,"billing_address":None}
QUOTE = {"client_id":None,"client_snapshot":{"name":"Acme","business_name":None,"phone":"9999999999","email":None,"billing_address":None,"gstin":None},"items":[{"description":"Svc","quantity":1,"unit_rate":100,"discount_percent":0}],"notes":None,"discount_percent":0}
INVOICE = {
    "document_type":"tax_invoice","client_id":None,
    "client_snapshot":{"name":"Acme","businessName":None,"phone":"9999999999","email":None,"billingAddress":None,"gstin":None},
    "supplier_snapshot":{"name":"Owner","businessName":"Biz","gstin":"27AABCU9603R1ZM","address":"Mumbai","stateCode":"27"},
    "place_of_supply":"27","is_inter_state":False,
    "items":[{"description":"Svc","hsn_sac":None,"quantity":1,"unit_rate":100,"discount_percent":0,"supply_treatment":"taxable","gst_rate_percent":18}],
    "notes":None,"terms":None,"source_quotation_id":None,
    "tax_summary":{"grandTotal":118},"computed_items":[{"description":"Svc","lineTotal":118}]
}


def test_same_key_different_payload_conflicts_client(client):
    app.dependency_overrides[get_verified_user] = as_user('u1')
    h={'Idempotency-Key':'same'}
    r1 = client.post('/api/clients', headers=h, json={'client': CLIENT})
    r2 = client.post('/api/clients', headers=h, json={'client': {**CLIENT,'name':'Different'}})
    assert r1.status_code==200
    assert r2.status_code==409
    assert r2.json()['detail']['code']=='IDEMPOTENCY_KEY_CONFLICT'


def test_same_key_reused_across_operations_conflicts(client):
    app.dependency_overrides[get_verified_user] = as_user('u1')
    h={'Idempotency-Key':'cross'}
    r1 = client.post('/api/clients', headers=h, json={'client': CLIENT})
    cid = r1.json()['id']
    # reuse same key for delete
    r2 = client.delete(f'/api/clients/{cid}?expected_version=1', headers=h)
    assert r2.status_code==409
    assert r2.json()['detail']['code']=='IDEMPOTENCY_KEY_CONFLICT'


def test_update_replay_and_delete_replay_and_mismatched_version(client):
    app.dependency_overrides[get_verified_user] = as_user('u1')
    created = client.post('/api/clients', headers={'Idempotency-Key':'c1'}, json={'client': CLIENT}).json()
    h={'Idempotency-Key':'u1'}
    up1 = client.put(f"/api/clients/{created['id']}", headers=h, json={'expected_version':1,'client':{**CLIENT,'name':'Updated'}})
    up2 = client.put(f"/api/clients/{created['id']}", headers=h, json={'expected_version':1,'client':{**CLIENT,'name':'Updated'}})
    assert up1.status_code==200 and up2.status_code==200
    assert up1.json()==up2.json()

    # mismatched expected version (same key used for different payload) should conflict
    bad = client.put(f"/api/clients/{created['id']}", headers={'Idempotency-Key':'u2'}, json={'expected_version':99,'client':{**CLIENT,'name':'Updated'}})
    assert bad.status_code==409

    # delete replay
    dkey={'Idempotency-Key':'d1'}
    d1 = client.delete(f"/api/clients/{created['id']}?expected_version=2", headers=dkey)
    d2 = client.delete(f"/api/clients/{created['id']}?expected_version=2", headers=dkey)
    assert d1.status_code==200 and d2.status_code==200
    assert d2.json()['deleted'] is True


def test_delete_same_key_different_expected_version_conflicts(client):
    app.dependency_overrides[get_verified_user] = as_user('u1')
    created = client.post('/api/clients', headers={'Idempotency-Key':'c1'}, json={'client': CLIENT}).json()
    h={'Idempotency-Key':'del'}
    # first attempt with wrong version will fail with VERSION_CONFLICT (not idempotency key conflict) but does not store mutation
    r1 = client.delete(f"/api/clients/{created['id']}?expected_version=99", headers=h)
    assert r1.status_code==409
    # same key but different expected version => different fingerprint, if retried after actual delete? Instead test two different payloads on same key:
    # Use a fresh key for actual delete, then different key is not needed. Better: same key different expected_version against existing resource.
    # create another client
    created2 = client.post('/api/clients', headers={'Idempotency-Key':'c2'}, json={'client': CLIENT}).json()
    h2={'Idempotency-Key':'del2'}
    ok = client.delete(f"/api/clients/{created2['id']}?expected_version=1", headers=h2)
    assert ok.status_code==200
    # replay same key different expected_version would be fingerprint conflict
    conflict = client.delete(f"/api/clients/{created2['id']}?expected_version=2", headers=h2)
    assert conflict.status_code==409
    assert conflict.json()['detail']['code']=='IDEMPOTENCY_KEY_CONFLICT'


def test_quotation_status_replay_and_different_target_status_conflict(client):
    app.dependency_overrides[get_verified_user] = as_user('u1')
    q = client.post('/api/quotations', headers={'Idempotency-Key':'q1'}, json={'quotation': QUOTE}).json()
    h={'Idempotency-Key':'s1'}
    r1 = client.patch(f"/api/quotations/{q['id']}/status", headers=h, json={'expected_version':1,'status':'sent'})
    r2 = client.patch(f"/api/quotations/{q['id']}/status", headers=h, json={'expected_version':1,'status':'sent'})
    assert r1.status_code==200 and r2.status_code==200
    assert r1.json()==r2.json()

    # same key different target status
    r3 = client.patch(f"/api/quotations/{q['id']}/status", headers={'Idempotency-Key':'s2'}, json={'expected_version':2,'status':'accepted'})
    assert r3.status_code==200
    r4 = client.patch(f"/api/quotations/{q['id']}/status", headers={'Idempotency-Key':'s2'}, json={'expected_version':2,'status':'declined'})
    assert r4.status_code==409
    assert r4.json()['detail']['code']=='IDEMPOTENCY_KEY_CONFLICT'


def test_concurrent_optimistic_update_conflict(client, fake_db):
    app.dependency_overrides[get_verified_user] = as_user('u1')
    created = client.post('/api/clients', headers={'Idempotency-Key':'c1'}, json={'client': CLIENT}).json()
    # simulate concurrent winner by bumping version in DB
    for doc in fake_db.clients.docs:
        if str(doc['_id']) == created['id']:
            doc['version'] = 2
            doc['name'] = 'Winner'
    r = client.put(f"/api/clients/{created['id']}", headers={'Idempotency-Key':'u-late'}, json={'expected_version':1,'client':{**CLIENT,'name':'Loser'}})
    assert r.status_code==409
    assert r.json()['detail']['code']=='VERSION_CONFLICT'


def test_cross_account_read_update_delete_rejected(client):
    app.dependency_overrides[get_verified_user] = as_user('u1')
    c = client.post('/api/clients', headers={'Idempotency-Key':'c1'}, json={'client': CLIENT}).json()
    q = client.post('/api/quotations', headers={'Idempotency-Key':'q1'}, json={'quotation': QUOTE}).json()
    inv = client.post('/api/invoices', headers={'Idempotency-Key':'i1'}, json={'invoice': INVOICE}).json()

    app.dependency_overrides[get_verified_user] = as_user('u2')
    # reads
    assert client.get(f"/api/clients/{c['id']}").status_code==404
    assert client.get(f"/api/quotations/{q['id']}").status_code==404
    assert client.get(f"/api/invoices/{inv['id']}").status_code==404
    # updates
    assert client.put(f"/api/clients/{c['id']}", headers={'Idempotency-Key':'x1'}, json={'expected_version':1,'client':CLIENT}).status_code==404
    assert client.patch(f"/api/quotations/{q['id']}/status", headers={'Idempotency-Key':'x2'}, json={'expected_version':1,'status':'sent'}).status_code==404
    assert client.put(f"/api/invoices/{inv['id']}", headers={'Idempotency-Key':'x3'}, json={'expected_version':1,'invoice':INVOICE}).status_code==404
    # deletes
    assert client.delete(f"/api/clients/{c['id']}?expected_version=1", headers={'Idempotency-Key':'x4'}).status_code==404
    assert client.delete(f"/api/quotations/{q['id']}?expected_version=1", headers={'Idempotency-Key':'x5'}).status_code==404
    assert client.delete(f"/api/invoices/{inv['id']}?expected_version=1", headers={'Idempotency-Key':'x6'}).status_code==404


def test_closed_account_rejected_for_protected_endpoints(fake_db):
    fake_db.accounts.docs = [{'_id':ObjectId(),'firebase_uid':'u1','status':'closed'}]
    app.dependency_overrides[get_database] = lambda: fake_db
    app.dependency_overrides[get_verified_user] = as_user('u1')
    try:
        with TestClient(app) as c:
            assert c.get('/api/clients').status_code==403
            assert c.get('/api/quotations').status_code==403
            assert c.get('/api/invoices').status_code==403
            assert c.get('/api/business-profile').status_code==403
    finally:
        app.dependency_overrides.clear()
