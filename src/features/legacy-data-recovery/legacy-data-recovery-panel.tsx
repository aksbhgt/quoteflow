import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { Colors, Fonts, Spacing } from '@/constants/theme';

import {
  createLegacyDataExport,
  inspectLegacyLocalData,
  type LegacyRecordInspection,
  type LegacyRecordStatus,
} from './legacy-data-recovery';
import { exportLegacyDataFile } from './legacy-data-export';

const STATUS_LABELS: Record<LegacyRecordStatus, string> = {
  missing: 'Not found',
  valid: 'Recognized shape',
  partial: 'Partial or unexpected shape',
  malformed: 'Malformed data',
  unknown_version: 'Unknown version',
};

function previewValue(value: string): string {
  const maxLength = 12_000;
  return value.length > maxLength
    ? `${value.slice(0, maxLength)}\n\n[Preview truncated. Export to inspect the complete original value.]`
    : value;
}

export default function LegacyDataRecoveryPanel() {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const [expanded, setExpanded] = useState(false);
  const [records, setRecords] = useState<LegacyRecordInspection[]>([]);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function toggleExpanded() {
    setError('');
    setNotice('');
    if (expanded) {
      setExpanded(false);
      return;
    }

    setExpanded(true);
    setLoading(true);
    setRecords([]);
    setPreviewKey(null);
    try {
      setRecords(await inspectLegacyLocalData());
    } catch (inspectionError) {
      setError(
        inspectionError instanceof Error
          ? inspectionError.message
          : 'Could not inspect preserved local data.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function exportRecords() {
    setError('');
    setNotice('');
    setExporting(true);
    try {
      await exportLegacyDataFile(await createLegacyDataExport());
      setNotice('Export prepared. Choose where to save or share the file.');
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : 'Could not export preserved local data.'
      );
    } finally {
      setExporting(false);
    }
  }

  const availableRecords = records.filter(
    (record) => record.rawValue !== null
  );

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => void toggleExpanded()}
        style={styles.header}>
        <Text style={[styles.heading, { color: theme.text }]}>
          Preserved legacy data
        </Text>
        <Text style={[styles.toggle, { color: theme.accent }]}>
          {expanded ? 'Hide' : 'Inspect and export'}
        </Text>
      </Pressable>

      {expanded ? (
        <View style={styles.content}>
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            These old local records have no verified account owner. QuoteFlow
            will not import them, even with confirmation. Export contains the
            original values; store or share it carefully.
          </Text>

          {loading ? (
            <ActivityIndicator color={theme.accent} />
          ) : (
            <>
              {error ? (
                <Text accessibilityRole="alert" style={[styles.message, { color: theme.accent }]}>
                  {error}
                </Text>
              ) : null}
              {availableRecords.length === 0 && !error ? (
                <Text style={[styles.description, { color: theme.textSecondary }]}>
                  No preserved legacy records were found.
                </Text>
              ) : null}

              {records.map((record) => (
                <View key={record.key} style={styles.record}>
                  <View
                    style={[
                      styles.recordDivider,
                      { borderTopColor: theme.border },
                    ]}
                  />
                  <Text style={[styles.recordTitle, { color: theme.text }]}>
                    {record.label}
                  </Text>
                  <Text style={[styles.status, { color: theme.textSecondary }]}>
                    {STATUS_LABELS[record.status]}
                    {record.recordCount === null
                      ? ''
                      : ` · ${record.recordCount} ${record.recordCount === 1 ? 'entry' : 'entries'}`}
                  </Text>
                  {record.rawValue !== null ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: previewKey === record.key }}
                      onPress={() =>
                        setPreviewKey((current) =>
                          current === record.key ? null : record.key
                        )
                      }>
                      <Text style={[styles.previewToggle, { color: theme.accent }]}>
                        {previewKey === record.key ? 'Hide raw preview' : 'Inspect raw preview'}
                      </Text>
                    </Pressable>
                  ) : null}
                  {previewKey === record.key && record.rawValue !== null ? (
                    <ScrollView
                      nestedScrollEnabled
                      style={[
                        styles.preview,
                        { borderColor: theme.border, backgroundColor: theme.background },
                      ]}>
                      <Text selectable style={[styles.previewText, { color: theme.text }]}>
                        {previewValue(record.rawValue)}
                      </Text>
                    </ScrollView>
                  ) : null}
                </View>
              ))}

              {availableRecords.length > 0 && !error ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={exporting}
                  onPress={() => void exportRecords()}
                  style={[
                    styles.exportButton,
                    { backgroundColor: theme.accent, opacity: exporting ? 0.7 : 1 },
                  ]}>
                  <Text style={styles.exportButtonText}>
                    {exporting ? 'Preparing export...' : 'Export original records'}
                  </Text>
                </Pressable>
              ) : null}
              {notice ? (
                <Text accessibilityRole="status" style={[styles.message, { color: theme.success }]}>
                  {notice}
                </Text>
              ) : null}
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.three,
    marginBottom: Spacing.two,
  },
  header: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  heading: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '700',
  },
  toggle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  content: {
    paddingTop: Spacing.two,
  },
  description: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: Spacing.two,
  },
  message: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: Spacing.two,
  },
  record: {
    paddingTop: Spacing.two,
    marginTop: Spacing.two,
  },
  recordDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.two,
  },
  recordTitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  status: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: Spacing.half,
  },
  previewToggle: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
    paddingTop: Spacing.one,
  },
  preview: {
    maxHeight: 180,
    borderWidth: 1,
    borderRadius: 6,
    marginTop: Spacing.one,
    padding: Spacing.two,
  },
  previewText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    lineHeight: 16,
  },
  exportButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    marginTop: Spacing.three,
  },
  exportButtonText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
  },
});
