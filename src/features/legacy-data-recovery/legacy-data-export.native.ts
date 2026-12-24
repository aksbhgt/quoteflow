import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function exportLegacyDataFile(contents: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('File sharing is not available on this device.');
  }

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const file = new File(Paths.cache, `quoteflow-legacy-data-${suffix}.json`);
  file.create();
  await file.write(contents);
  await Sharing.shareAsync(file.uri, {
    dialogTitle: 'Export preserved QuoteFlow data',
    mimeType: 'application/json',
  });
}
