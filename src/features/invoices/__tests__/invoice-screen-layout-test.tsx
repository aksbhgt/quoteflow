import React, { Children, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Modal, Text, View } from 'react-native';
import { Colors } from '@/constants/theme';
import { openFinalizationConfirmation } from '@/features/invoices/finalization-confirmation';
import { InvoiceScreenLayout } from '@/features/invoices/invoice-screen-layout';
import ts from 'typescript';

jest.mock('@/constants/theme', () => ({
  Colors: {
    light: {
      text: '#242522',
      backgroundElement: '#FFFFFF',
      textSecondary: '#77786F',
      accent: '#B85F43',
      border: '#E6E2D9',
      success: '#47745D',
    },
    dark: {
      text: '#F0EEE7',
      backgroundElement: '#202722',
      textSecondary: '#A6ADA4',
      accent: '#D17B5E',
      border: '#354039',
      success: '#83B496',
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

describe('invoice screen finalization layout', () => {
  test('invoice details render the shared layout', () => {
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
    let detailsBranchUsesLayout = false;

    function inspect(node: ts.Node) {
      if (
        ts.isIfStatement(node) &&
        node.expression.getText(sourceFile).includes("invoiceMode === 'details'")
      ) {
        function inspectDetailsBranch(branchNode: ts.Node) {
          if (
            ts.isJsxOpeningElement(branchNode) &&
            ts.isIdentifier(branchNode.tagName) &&
            branchNode.tagName.text === 'InvoiceScreenLayout'
          ) {
            detailsBranchUsesLayout = true;
          }
          ts.forEachChild(branchNode, inspectDetailsBranch);
        }

        inspectDetailsBranch(node.thenStatement);
      }

      ts.forEachChild(node, inspect);
    }

    inspect(sourceFile);

    expect(detailsBranchUsesLayout).toBe(true);
  });

  test('details content shares the visible confirmation modal, and Cancel does not finalize', () => {
    const onCancelFinalization = jest.fn();
    const onConfirmFinalization = jest.fn();
    const layout = InvoiceScreenLayout({
      children: <Text>Invoice details</Text>,
      style: {},
      theme: Colors.light,
      finalizationConfirmation: {
        ...openFinalizationConfirmation(),
        error: 'Could not finalize invoice.',
      },
      saving: false,
      onCancelFinalization,
      onConfirmFinalization,
    });
    const elements = collectElements(layout);
    const modal = elements.find((element) => element.type === Modal);
    const accessibleModalContent = elements.find(
      (element) =>
        element.type === View &&
        element.props.importantForAccessibility === 'yes'
    );
    const cancelButton = elements.find(
      (element) =>
        element.props.accessibilityLabel === 'Cancel invoice finalization'
    );
    const roles = elements
      .map((element) => element.props.accessibilityRole)
      .filter((role): role is string => role !== undefined);

    expect(elements.some((element) => element.props.children === 'Invoice details')).toBe(true);
    expect(modal?.props.visible).toBe(true);
    expect(accessibleModalContent?.props.accessibilityViewIsModal).toBe(true);
    expect(roles).toEqual(expect.arrayContaining(['alert', 'button', 'header']));
    expect(roles.every((role) => ['alert', 'button', 'header'].includes(role))).toBe(true);
    expect(cancelButton?.props.onPress).toBeDefined();
    cancelButton?.props.onPress?.();

    expect(onCancelFinalization).toHaveBeenCalledTimes(1);
    expect(onConfirmFinalization).not.toHaveBeenCalled();
  });

  test('delete draft confirmation modal shows, cancel closes without deleting, confirm triggers delete', () => {
    const onCancelDelete = jest.fn();
    const onConfirmDelete = jest.fn();
    const layout = InvoiceScreenLayout({
      children: <Text>Invoice details</Text>,
      style: {},
      theme: Colors.light,
      finalizationConfirmation: { visible: false, submitting: false, error: null },
      saving: false,
      onCancelFinalization: jest.fn(),
      onConfirmFinalization: jest.fn(),
      deleteConfirmation: { visible: true, submitting: false, error: null },
      onCancelDelete,
      onConfirmDelete,
    });
    const elements = collectElements(layout);
    const modals = elements.filter((element) => element.type === Modal);
    const deleteModal = modals.find((m) => collectElements(m.props.children).some((e) => e.props.children === 'Delete invoice?'));
    const cancelButton = elements.find((element) => element.props.accessibilityLabel === 'Cancel invoice deletion');
    const confirmButton = elements.find((element) => element.props.accessibilityLabel === 'Confirm invoice deletion');

    expect(deleteModal?.props.visible).toBe(true);
    expect(elements.some((e) => e.props.children === 'This invoice will be permanently deleted. This action cannot be undone.')).toBe(true);
    cancelButton?.props.onPress?.();
    expect(onCancelDelete).toHaveBeenCalledTimes(1);
    expect(onConfirmDelete).not.toHaveBeenCalled();

    confirmButton?.props.onPress?.();
    expect(onConfirmDelete).toHaveBeenCalledTimes(1);
  });

  test('delete draft modal shows error and disables actions while submitting', () => {
    const onCancelDelete = jest.fn();
    const onConfirmDelete = jest.fn();
    const layout = InvoiceScreenLayout({
      children: <Text>Invoice details</Text>,
      style: {},
      theme: Colors.light,
      finalizationConfirmation: { visible: false, submitting: false, error: null },
      saving: false,
      onCancelFinalization: jest.fn(),
      onConfirmFinalization: jest.fn(),
      deleteConfirmation: { visible: true, submitting: true, error: 'Could not delete this invoice.' },
      onCancelDelete,
      onConfirmDelete,
    });
    const elements = collectElements(layout);
    const cancelButton = elements.find((element) => element.props.accessibilityLabel === 'Cancel invoice deletion');
    const confirmButton = elements.find((element) => element.props.accessibilityLabel === 'Confirm invoice deletion');

    expect(elements.some((e) => e.props.children === 'Could not delete this invoice.')).toBe(true);
    expect(cancelButton?.props.disabled).toBe(true);
    expect(confirmButton?.props.disabled).toBe(true);
  });

  test('invoice delete uses modal state (no Alert.alert confirmation)', () => {
    const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string; }>('fs');
    const source = fs.readFileSync('src/app/(app)/documents.tsx', 'utf8');
    expect(source).toContain('invoiceDeleteConfirmation');
    expect(source).toContain('confirmDeleteInvoice');
    expect(source).toContain('cancelDeleteInvoice');
    // delete draft handler should not use Alert.alert
    const start = source.indexOf('function handleDeleteInvoice()');
    const end = source.indexOf('function handleFinalizeInvoice()');
    const block = source.slice(start, end);
    expect(block).not.toContain('Alert.alert');
    expect(block).toContain('setInvoiceDeleteConfirmation');
  });

  test('cancel invoice confirmation modal renders and cancel does not confirm', () => {
    const onCancelCancel = jest.fn();
    const onConfirmCancel = jest.fn();
    const layout = InvoiceScreenLayout({
      children: <Text>Invoice details</Text>,
      style: {},
      theme: Colors.light,
      finalizationConfirmation: { visible: false, submitting: false, error: null },
      saving: false,
      onCancelFinalization: jest.fn(),
      onConfirmFinalization: jest.fn(),
      cancelConfirmation: { visible: true, submitting: false, error: null },
      cancelInvoiceNumber: 'INV-2026-27-0001',
      onCancelCancel,
      onConfirmCancel,
    });
    const elements = collectElements(layout);
    const cancelButton = elements.find((element) => element.props.accessibilityLabel === 'Go back without cancelling invoice');
    const confirmButton = elements.find((element) => element.props.accessibilityLabel === 'Confirm invoice cancellation');

    expect(elements.some((e) => e.props.children === 'Cancel invoice?')).toBe(true);
    expect(elements.some((e) => typeof e.props.children === 'string' && e.props.children.includes('INV-2026-27-0001'))).toBe(true);
    cancelButton?.props.onPress?.();
    expect(onCancelCancel).toHaveBeenCalledTimes(1);
    expect(onConfirmCancel).not.toHaveBeenCalled();
    confirmButton?.props.onPress?.();
    expect(onConfirmCancel).toHaveBeenCalledTimes(1);
  });

  test('invoice cancel uses modal state (no Alert.alert confirmation)', () => {
    const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string; }>('fs');
    const source = fs.readFileSync('src/app/(app)/documents.tsx', 'utf8');
    expect(source).toContain('invoiceCancelConfirmation');
    expect(source).toContain('confirmCancelInvoice');
    expect(source).toContain('cancelCancelInvoice');
    const start = source.indexOf('function handleCancelInvoice()');
    const end = source.indexOf('async function confirmCancelInvoice()');
    const block = source.slice(start, end);
    expect(block).not.toContain('Alert.alert');
    expect(block).toContain('openInvoiceCancelConfirmation');
  });

  test('cancelled invoices expose a Delete action while finalized invoices do not', () => {
    const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string; }>('fs');
    const source = fs.readFileSync('src/app/(app)/documents.tsx', 'utf8');
    expect(source).toContain('Delete cancelled invoice');
    expect(source).toContain("isCancelled ? (");
    // delete action is gated to draft/cancelled in handler
    const start = source.indexOf('function handleDeleteInvoice()');
    const end = source.indexOf('function cancelDeleteInvoice()');
    const block = source.slice(start, end);
    expect(block).toContain("selectedInvoice.status !== 'draft'");
    expect(block).toContain("selectedInvoice.status !== 'cancelled'");
  });
});
