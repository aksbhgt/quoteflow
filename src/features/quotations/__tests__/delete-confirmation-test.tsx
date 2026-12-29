import { Children, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Modal, View } from 'react-native';
import ts from 'typescript';

import { QuotationDeleteConfirmationModal } from '../quotation-delete-confirmation-modal';
import {
  cancelQuotationDeleteConfirmation,
  executeQuotationDeletion,
  INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE,
  openQuotationDeleteConfirmation,
  removeQuotationFromList,
  type QuotationDeleteConfirmationState,
} from '../delete-confirmation';
import type { Quotation } from '../types';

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

const quotation = (id: string, quotationNumber: string): Quotation => ({
  id,
  quotationNumber,
  status: 'draft',
  clientId: null,
  clientSnapshot: null,
  items: [],
  notes: null,
  subtotal: 0,
  discountPercent: 0,
  discountAmount: 0,
  grandTotal: 0,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const theme = {
  text: '#101828',
  backgroundElement: '#FFFFFF',
  textSecondary: '#7B8188',
  accent: '#004B40',
  border: '#D7E7DA',
  outline: '#247c2f',
} as never;

describe('quotation delete confirmation state', () => {
  test('opens a confirmation dialog and cancels back to closed state', () => {
    const opened = openQuotationDeleteConfirmation();
    expect(opened).toEqual({ visible: true, submitting: false, error: null });
    expect(cancelQuotationDeleteConfirmation(opened)).toBe(
      INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE
    );
  });

  test('cancel leaves a submitting dialog unchanged', () => {
    const submitting = { visible: true, submitting: true, error: null };
    expect(cancelQuotationDeleteConfirmation(submitting)).toBe(submitting);
  });

  test('cancelled deletion never calls the backend', async () => {
    const deleteFn = jest.fn(async () => {});
    const cancelled = cancelQuotationDeleteConfirmation(
      openQuotationDeleteConfirmation()
    );
    const result = await executeQuotationDeletion(cancelled, 'q1', deleteFn);

    expect(result.started).toBe(false);
    expect(result.deletedQuotationId).toBeNull();
    expect(deleteFn).not.toHaveBeenCalled();
  });

  test('successful deletion removes the deleted quotation from the UI list', async () => {
    const quotations = [
      quotation('q1', 'QTN-2026-0001'),
      quotation('q2', 'QTN-2026-0002'),
    ];
    const deleteFn = jest.fn(async () => {});
    const result = await executeQuotationDeletion(
      openQuotationDeleteConfirmation(),
      'q1',
      deleteFn
    );

    expect(result.started).toBe(true);
    expect(result.deletedQuotationId).toBe('q1');
    expect(result.state).toBe(INITIAL_QUOTATION_DELETE_CONFIRMATION_STATE);
    expect(deleteFn).toHaveBeenCalledTimes(1);
    expect(
      removeQuotationFromList(quotations, result.deletedQuotationId!).map(
        (item) => item.id
      )
    ).toEqual(['q2']);
  });

  test('duplicate deletion requests are prevented while submitting', async () => {
    const deleteFn = jest.fn(async () => {});
    const holder: { state: QuotationDeleteConfirmationState | null } = {
      state: null,
    };
    const first = executeQuotationDeletion(
      openQuotationDeleteConfirmation(),
      'q1',
      deleteFn,
      undefined,
      (state) => {
        holder.state = state;
      }
    );
    expect(holder.state?.submitting).toBe(true);

    const duplicate = await executeQuotationDeletion(
      holder.state!,
      'q1',
      deleteFn
    );
    expect(duplicate.started).toBe(false);
    expect(duplicate.deletedQuotationId).toBeNull();
    expect(deleteFn).toHaveBeenCalledTimes(1);

    const firstResult = await first;
    expect(firstResult.deletedQuotationId).toBe('q1');
  });

  test('backend failure keeps the dialog open with an error and does not remove the quotation', async () => {
    const failure = new Error('Database unavailable.');
    const result = await executeQuotationDeletion(
      openQuotationDeleteConfirmation(),
      'q1',
      jest.fn(async () => {
        throw failure;
      }),
      (error) => `Could not delete quotation: ${(error as Error).message}`
    );

    expect(result.started).toBe(true);
    expect(result.deletedQuotationId).toBeNull();
    expect(result.state).toEqual({
      visible: true,
      submitting: false,
      error: 'Could not delete quotation: Database unavailable.',
    });
  });

  test('not-found and unauthorized failures surface messages without success', async () => {
    const unauthorized = await executeQuotationDeletion(
      openQuotationDeleteConfirmation(),
      'q1',
      jest.fn(async () => {
        throw new Error('Sign in again.');
      })
    );
    expect(unauthorized.deletedQuotationId).toBeNull();
    expect(unauthorized.state.error).toBe('Sign in again.');
    expect(unauthorized.state.visible).toBe(true);

    const missing = await executeQuotationDeletion(
      openQuotationDeleteConfirmation(),
      'q1',
      jest.fn(async () => {
        throw new Error('Quotation not found.');
      })
    );
    expect(missing.deletedQuotationId).toBeNull();
    expect(missing.state.error).toBe('Quotation not found.');
    expect(missing.state.visible).toBe(true);
  });
});

describe('quotation delete confirmation modal', () => {
  test('shows an accessible confirmation with cancel and delete actions', () => {
    const onCancel = jest.fn();
    const onConfirm = jest.fn();
    const modal = QuotationDeleteConfirmationModal({
      quotationNumber: 'QTN-2026-0001',
      theme,
      confirmation: openQuotationDeleteConfirmation(),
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
      (element) =>
        element.props.accessibilityLabel === 'Cancel quotation deletion'
    );
    const confirmButton = elements.find(
      (element) =>
        element.props.accessibilityLabel === 'Confirm quotation deletion'
    );

    expect(modalElement?.props.visible).toBe(true);
    expect(overlay).toBeDefined();
    expect(
      elements.some(
        (element) =>
          typeof element.props.children === 'string' &&
          element.props.children.includes('Existing invoices are not affected')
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
    const modal = QuotationDeleteConfirmationModal({
      quotationNumber: 'QTN-2026-0001',
      theme,
      confirmation: {
        visible: true,
        submitting: true,
        error: 'Could not delete this quotation.',
      },
      onCancel: jest.fn(),
      onConfirm: jest.fn(),
    });
    const elements = collectElements(modal);
    const cancelButton = elements.find(
      (element) =>
        element.props.accessibilityLabel === 'Cancel quotation deletion'
    );
    const confirmButton = elements.find(
      (element) =>
        element.props.accessibilityLabel === 'Confirm quotation deletion'
    );

    expect(
      elements.some(
        (element) =>
          element.props.children === 'Could not delete this quotation.'
      )
    ).toBe(true);
    expect(
      elements.some((element) => element.props.children === 'Deleting...')
    ).toBe(true);
    expect(cancelButton?.props.disabled).toBe(true);
    expect(confirmButton?.props.disabled).toBe(true);
  });

  test('documents delete handlers use the modal and immediate list refresh instead of Alert.alert', () => {
    const fs = jest.requireActual<{
      readFileSync: (path: string, encoding: 'utf8') => string;
    }>('fs');
    const sourcePath = 'src/app/(app)/documents.tsx';
    const source = fs.readFileSync(sourcePath, 'utf8');
    const sourceFile = ts.createSourceFile(
      sourcePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const functions: Record<string, string> = {};

    function inspect(node: ts.Node) {
      if (ts.isFunctionDeclaration(node) && node.name) {
        const name = node.name.text;
        if (
          name === 'handleDeleteQuotation' ||
          name === 'cancelDeleteQuotation' ||
          name === 'confirmDeleteQuotation'
        ) {
          functions[name] = node.getText(sourceFile);
        }
      }
      ts.forEachChild(node, inspect);
    }

    inspect(sourceFile);
    expect(source).toContain('QuotationDeleteConfirmationModal');
    expect(source).toContain('openQuotationDeleteConfirmation');
    expect(source).toContain('removeQuotationFromList');
    expect(functions.handleDeleteQuotation).toBeDefined();
    expect(functions.cancelDeleteQuotation).toBeDefined();
    expect(functions.confirmDeleteQuotation).toBeDefined();
    for (const block of Object.values(functions)) {
      expect(block).not.toContain('Alert.alert');
    }
    expect(functions.confirmDeleteQuotation).toContain(
      'removeQuotationFromList'
    );
    expect(functions.confirmDeleteQuotation).toContain('setQuotationNotice');
    expect(functions.confirmDeleteQuotation).toContain('deleteQuotation(');
  });
});
