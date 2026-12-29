import ts from 'typescript';

import { deleteClient, getClients } from '../client-storage';

const mockApiRequest = jest.fn();
jest.mock('../../auth/api-client', () => {
  const actual = jest.requireActual('../../auth/api-client');
  return { ...actual, authenticatedApiRequest: (...args: unknown[]) => mockApiRequest(...args) };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'req-1' }));

const apiClient = (id: string, name: string) => ({
  id,
  name,
  phone: '9876543210',
  business_name: null,
  email: null,
  gstin: null,
  billing_address: null,
  version: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

function readSource(path: string): { source: string; sourceFile: ts.SourceFile } {
  const fs = jest.requireActual<{
    readFileSync: (filePath: string, encoding: 'utf8') => string;
  }>('fs');
  const source = fs.readFileSync(path, 'utf8');
  return {
    source,
    sourceFile: ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    ),
  };
}

describe('deleted client filtering for new quotation selection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('only active clients returned by the backend appear after deletion refresh', async () => {
    const active = apiClient('c-active', 'Active Client');
    const doomed = apiClient('c-doomed', 'Doomed Client');
    mockApiRequest
      .mockResolvedValueOnce({ items: [active, doomed] })
      .mockResolvedValueOnce({ deleted: true, id: 'c-doomed' })
      .mockResolvedValueOnce({ items: [active] });

    const before = await getClients();
    expect(before.map((client) => client.id)).toEqual([
      'c-active',
      'c-doomed',
    ]);

    await deleteClient('c-doomed', 1);
    const after = await getClients();
    expect(after.map((client) => client.id)).toEqual(['c-active']);
  });

  test('deleted client stays excluded after an app restart (fresh fetch)', async () => {
    const active = apiClient('c-active', 'Active Client');
    mockApiRequest.mockResolvedValue({ items: [active] });

    // Simulate reopening the app: there is no local persisted client list; the screen fetches again.
    const restarted = await getClients();
    const restartedAgain = await getClients();
    expect(restarted.map((client) => client.id)).toEqual(['c-active']);
    expect(restartedAgain.map((client) => client.id)).toEqual(['c-active']);
    expect(mockApiRequest).toHaveBeenNthCalledWith(1, {
      path: '/api/clients',
      method: 'GET',
    });
    expect(mockApiRequest).toHaveBeenNthCalledWith(2, {
      path: '/api/clients',
      method: 'GET',
    });
  });

  test('client selection does not use locally persisted client caches', () => {
    for (const path of [
      'src/features/clients/client-storage.ts',
      'src/features/quotations/quotation-form.tsx',
      'src/app/(app)/documents.tsx',
    ]) {
      const { source } = readSource(path);
      expect(source).not.toContain(
        "@react-native-async-storage/async-storage"
      );
      expect(source).not.toContain('@quoteflow/clients');
      expect(source).not.toMatch(/\bAsyncStorage\.(get|set|remove|multi)/);
    }
  });

  test('documents screen refreshes clients on focus and when opening a new quotation', () => {
    const sourcePath = 'src/app/(app)/documents.tsx';
    const { source, sourceFile } = readSource(sourcePath);
    const functions: Record<string, string> = {};
    const focusCallbacks: string[] = [];

    function inspect(node: ts.Node) {
      if (ts.isFunctionDeclaration(node) && node.name) {
        const name = node.name.text;
        if (name === 'openNewQuotation') {
          functions[name] = node.getText(sourceFile);
        }
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer
      ) {
        const name = node.name.text;
        if (name === 'loadAll' || name === 'refreshClients') {
          functions[name] = node.getText(sourceFile);
        }
      }
      if (ts.isCallExpression(node)) {
        const expression = node.expression.getText(sourceFile);
        if (expression === 'useFocusEffect') {
          focusCallbacks.push(node.arguments.map((arg) => arg.getText(sourceFile)).join(', '));
        }
      }
      ts.forEachChild(node, inspect);
    }

    inspect(sourceFile);

    expect(source).toContain('useFocusEffect');
    expect(focusCallbacks.some((callback) => callback.includes('loadAll'))).toBe(true);
    expect(functions.loadAll).toContain('getClients()');
    expect(functions.loadAll).toContain('setClients(cs)');
    expect(functions.refreshClients).toContain('getClients()');
    expect(functions.refreshClients).toContain('setClients(cs)');
    expect(functions.openNewQuotation).toContain('refreshClients()');
  });
});
