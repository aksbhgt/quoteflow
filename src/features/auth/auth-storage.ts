import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const BOOTSTRAP_REQUEST_PREFIX = '@quoteflow/bootstrap-request:';
const DELETE_REQUEST_PREFIX = '@quoteflow/delete-account-request:';

function browserStorage(): Storage {
  if (typeof window === 'undefined') {
    throw new Error('Browser storage is unavailable outside the web app.');
  }
  return window.localStorage;
}

function bootstrapRequestKey(userId: string): string {
  return `${BOOTSTRAP_REQUEST_PREFIX}${userId}`;
}

function deleteAccountRequestKey(userId: string): string {
  return `${DELETE_REQUEST_PREFIX}${userId}`;
}

export async function getBootstrapRequestId(
  userId: string
): Promise<string | null> {
  const key = bootstrapRequestKey(userId);
  if (Platform.OS === 'web') return browserStorage().getItem(key);
  return SecureStore.getItemAsync(key);
}

export async function setBootstrapRequestId(
  userId: string,
  requestId: string
): Promise<void> {
  const key = bootstrapRequestKey(userId);
  if (Platform.OS === 'web') {
    browserStorage().setItem(key, requestId);
    return;
  }
  await SecureStore.setItemAsync(key, requestId);
}

export async function clearBootstrapRequestId(userId: string): Promise<void> {
  const key = bootstrapRequestKey(userId);
  if (Platform.OS === 'web') {
    browserStorage().removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function getDeleteAccountRequestId(userId: string): Promise<string | null> {
  const key = deleteAccountRequestKey(userId);
  if (Platform.OS === 'web') return browserStorage().getItem(key);
  return SecureStore.getItemAsync(key);
}

export async function setDeleteAccountRequestId(userId: string, requestId: string): Promise<void> {
  const key = deleteAccountRequestKey(userId);
  if (Platform.OS === 'web') {
    browserStorage().setItem(key, requestId);
    return;
  }
  await SecureStore.setItemAsync(key, requestId);
}

export async function clearDeleteAccountRequestId(userId: string): Promise<void> {
  const key = deleteAccountRequestKey(userId);
  if (Platform.OS === 'web') {
    browserStorage().removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
