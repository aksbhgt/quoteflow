import { Children, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Modal, View } from 'react-native';
import ts from 'typescript';

import { ClientDeleteConfirmationModal } from '../client-delete-confirmation-modal';
import {
  cancelClientDeleteConfirmation,
  executeClientDeletion,
  INITIAL_CLIENT_DELETE_CONFIRMATION_STATE,
  openClientDeleteConfirmation,
  removeClientFromList,
  type ClientDeleteConfirmationState,
} from '../delete-confirmation';
import type { Client } from '../types';

jest.mock('@/constants/theme', () => ({
  Colors: {
    light: {
      text: '#101828',
      backgroundElement: '#FFFFFF',
      textSecondary: '#7B8188',
      accent: '#004B40',
      border: '#D7E7DA',
      outline: '#247c2f',
    },
  },
  Fonts: { sans: 'system-ui' },
  Spacing: { two: 8, three: 16, four: 24 },
}));

type InspectableProps = {
  children?: ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  accessibilityViewIsModal?: boolean;
  importantForAccessibility?: string;
  onPress?: () => void;
  onRequestClose?: () => void;
  visible?: boolean;
  disabled?: boolean;
};

function collectElements(node: ReactNode): ReactElement<InspectableProps>[] {
  const elements: ReactElement<InspectableProps>[] = [];
  Children.forEach(node, (child) => {
    if (!isValidElement(child)) return;
    const element = child as ReactElement<InspectableProps>;
    elements.push(element, ...collectElements(element.props.children));
  });
  return elements;
}

const client = (id: string, name: string): Client => ({
  id,
  name,
  phone: '9876543210',
  businessName: null,
  email: null,
  gstin: null,
  billingAddress: null,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

describe('client delete confirmation state', () => {
  test('opens a confirmation dialog and cancels back to closed state', () => {
    const opened = openClientDeleteConfirmation();
    expect(opened).toEqual({ visible: true, submitting: false, error: null });

    expect(cancelClientDeleteConfirmation(opened)).toBe(
      INITIAL_CLIENT_DELETE_CONFIRMATION_STATE
    );
  });

  test('cancel leaves a submitting dialog unchanged', () => {
    const submitting = { visible: true, submitting: true, error: null };
    expect(cancelClientDeleteConfirmation(submitting)).toBe(submitting);
  });

  test('cancelled deletion never calls the backend', async () => {
    const deleteFn = jest.fn(async () => {});
    const cancelled = cancelClientDeleteConfirmation(
      openClientDeleteConfirmation()
    );
    const result = await executeClientDeletion(cancelled, 'c1', deleteFn);

    expect(result.started).toBe(false);
    expect(result.deletedClientId).toBeNull();
    expect(deleteFn).not.toHaveBeenCalled();
  });

  test('successful deletion removes the deleted client from the UI list', async () => {
    const clients = [client('c1', 'Acme'), client('c2', 'Beta')];
    const deleteFn = jest.fn(async () => {});
    const result = await executeClientDeletion(
      openClientDeleteConfirmation(),
      'c1',
      deleteFn
    );

    expect(result.started).toBe(true);
    expect(result.deletedClientId).toBe('c1');
    expect(result.state).toBe(INITIAL_CLIENT_DELETE_CONFIRMATION_STATE);
    expect(deleteFn).toHaveBeenCalledTimes(1);
    expect(removeClientFromList(clients, result.deletedClientId!).map((c) => c.id)).toEqual(['c2']);
  });

  test('duplicate deletion requests are prevented while submitting', async () => {
    const deleteFn = jest.fn(async () => {});
    const holder: { state: ClientDeleteConfirmationState | null } = { state: null };
    const first = executeClientDeletion(
      openClientDeleteConfirmation(),
      'c1',
      deleteFn,
      undefined,
      (state) => {
        holder.state = state;
      }
    );
    expect(holder.state?.submitting).toBe(true);

    const duplicate = await executeClientDeletion(holder.state!, 'c1', deleteFn);
    expect(duplicate.started).toBe(false);
    expect(duplicate.deletedClientId).toBeNull();
    expect(deleteFn).toHaveBeenCalledTimes(1);

    const firstResult = await first;
    expect(firstResult.deletedClientId).toBe('c1');
  });

  test('backend failure keeps the dialog open with an error and does not remove the client', async () => {
    const failure = new Error('Database unavailable.');
    const result = await executeClientDeletion(
      openClientDeleteConfirmation(),
      'c1',
      jest.fn(async () => {
        throw failure;
      }),
      (error) => `Could not delete client: ${(error as Error).message}`
    );

    expect(result.started).toBe(true);
    expect(result.deletedClientId).toBeNull();
    expect(result.state).toEqual({
      visible: true,
      submitting: false,
      error: 'Could not delete client: Database unavailable.',
    });
  });
});

describe('client delete confirmation modal', () => {
  test('shows an accessible confirmation with cancel and delete actions', () => {
    const onCancel = jest.fn();
    const onConfirm = jest.fn();
    const modal = ClientDeleteConfirmationModal({
      clientName: 'Acme Co',
      theme: {
        text: '#101828',
        backgroundElement: '#FFFFFF',
        textSecondary: '#7B8188',
        accent: '#004B40',
        border: '#D7E7DA',
        outline: '#247c2f',
      } as never,
      confirmation: openClientDeleteConfirmation(),
      onCancel,
      onConfirm,
    });
    const elements = collectElements(modal);
    const modalElement = elements.find((element) => element.type === Modal);
    const overlay = elements.find(
      (element) =>
        element.type === View &&
        element.props.accessibilityViewIsModal === true &&
        element.props.importantForAccessibility === 'yes'
    );
    const cancelButton = elements.find(
      (element) => element.props.accessibilityLabel === 'Cancel client deletion'
    );
    const confirmButton = elements.find(
      (element) => element.props.accessibilityLabel === 'Confirm client deletion'
    );

    expect(modalElement?.props.visible).toBe(true);
    expect(overlay).toBeDefined();
    expect(
      elements.some(
        (element) =>
          typeof element.props.children === 'string' &&
          element.props.children.includes('Existing quotations and invoices will be kept')
      )
    ).toBe(true);
    expect(cancelButton?.props.disabled).toBe(false);
    expect(confirmButton?.props.disabled).toBe(false);

    cancelButton?.props.onPress?.();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    confirmButton?.props.onPress?.();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  test('shows backend error and disables actions while deleting', () => {
    const modal = ClientDeleteConfirmationModal({
      clientName: 'Acme Co',
      theme: {
        text: '#101828',
        backgroundElement: '#FFFFFF',
        textSecondary: '#7B8188',
        accent: '#004B40',
        border: '#D7E7DA',
        outline: '#247c2f',
      } as never,
      confirmation: {
        visible: true,
        submitting: true,
        error: 'Could not delete this client.',
      },
      onCancel: jest.fn(),
      onConfirm: jest.fn(),
    });
    const elements = collectElements(modal);
    const cancelButton = elements.find(
      (element) => element.props.accessibilityLabel === 'Cancel client deletion'
    );
    const confirmButton = elements.find(
      (element) => element.props.accessibilityLabel === 'Confirm client deletion'
    );

    expect(elements.some((element) => element.props.children === 'Could not delete this client.')).toBe(true);
    expect(elements.some((element) => element.props.children === 'Deleting...')).toBe(true);
    expect(cancelButton?.props.disabled).toBe(true);
    expect(confirmButton?.props.disabled).toBe(true);
  });

  test('client delete handler uses modal confirmation instead of Alert.alert', () => {
    const fs = jest.requireActual<{
      readFileSync: (path: string, encoding: 'utf8') => string;
    }>('fs');
    const sourcePath = 'src/app/(app)/clients.tsx';
    const source = fs.readFileSync(sourcePath, 'utf8');
    const sourceFile = ts.createSourceFile(
      sourcePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const functions: string[] = [];

    function inspect(node: ts.Node) {
      if (ts.isFunctionDeclaration(node) && node.name) {
        const name = node.name.text;
        if (
          name === 'handleDelete' ||
          name === 'cancelDeleteClient' ||
          name === 'confirmDeleteClient'
        ) {
          functions.push(node.getText(sourceFile));
        }
      }
      ts.forEachChild(node, inspect);
    }

    inspect(sourceFile);
    expect(source).toContain('ClientDeleteConfirmationModal');
    expect(source).toContain('openClientDeleteConfirmation');
    expect(source).toContain('removeClientFromList');
    expect(functions.length).toBeGreaterThanOrEqual(2);
    for (const block of functions) {
      expect(block).not.toContain('Alert.alert');
    }
  });
});
