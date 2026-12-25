import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';

import { Colors, Fonts, MaxContentWidth, Spacing } from '@/constants/theme';
import type { GSTRegistrationStatus } from '../invoices/types';
import {
  stateCodeFromGSTIN,
  validateGSTIN,
} from '../invoices/validation';
import { BusinessProfileValidationError } from './business-profile-storage';
import type {
  BusinessProfileFormData,
  BusinessProfileFormErrors,
} from './types';
import {
  normalizeBusinessProfileFormData,
  validateBusinessProfileForm,
} from './validation';

type ProfileFieldKey = Exclude<
  keyof BusinessProfileFormData,
  'registrationStatus'
>;

type Props = {
  initialValues: BusinessProfileFormData;
  onSubmit: (data: BusinessProfileFormData) => Promise<void>;
  onCancel?: () => void;
};

const REGISTRATION_OPTIONS: {
  value: GSTRegistrationStatus;
  label: string;
}[] = [
  { value: 'regular', label: 'Regular' },
  { value: 'composition', label: 'Composition' },
  { value: 'unregistered', label: 'Unregistered' },
];

const PROFILE_FIELDS: {
  key: ProfileFieldKey;
  label: string;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  multiline?: boolean;
}[] = [
  {
    key: 'ownerName',
    label: 'Owner or contact name',
    placeholder: 'Enter the owner or contact name',
    autoCapitalize: 'words',
  },
  {
    key: 'businessName',
    label: 'Business or trade name',
    placeholder: 'Enter the business name',
    autoCapitalize: 'words',
  },
  {
    key: 'gstin',
    label: 'GSTIN',
    placeholder: '15-character GSTIN',
    autoCapitalize: 'characters',
  },
  {
    key: 'address',
    label: 'Business address',
    placeholder: 'Enter the complete business address',
    multiline: true,
  },
  {
    key: 'stateCode',
    label: 'State code',
    placeholder: 'Two-digit code, e.g. 27',
    keyboardType: 'number-pad',
    autoCapitalize: 'none',
  },
];

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Could not save the business profile. Please try again.';
}

export default function BusinessProfileForm({
  initialValues,
  onSubmit,
  onCancel,
}: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const [form, setForm] = useState(initialValues);
  const [errors, setErrors] = useState<BusinessProfileFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  function updateField(field: keyof BusinessProfileFormData, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      const next = { ...current, [field]: undefined };
      if (field === 'gstin' || field === 'stateCode') {
        next.gstin = undefined;
        next.stateCode = undefined;
      }
      if (field === 'registrationStatus') next.gstin = undefined;
      return next;
    });
    setSaveError('');
  }

  async function handleSubmit() {
    const normalized = normalizeBusinessProfileFormData(form);
    const validationErrors = validateBusinessProfileForm(normalized);
    setErrors(validationErrors);
    setSaveError('');

    if (Object.keys(validationErrors).length > 0) return;

    setSaving(true);
    try {
      await onSubmit(normalized);
    } catch (error) {
      if (error instanceof BusinessProfileValidationError) {
        setErrors(error.fieldErrors);
      } else {
        setSaveError(errorMessage(error));
      }
    } finally {
      setSaving(false);
    }
  }

  const isRegistered =
    form.registrationStatus === 'regular' ||
    form.registrationStatus === 'composition';
  const canDeriveStateCode =
    !validateGSTIN(form.gstin) && stateCodeFromGSTIN(form.gstin) !== null;

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.container}>
          <Text style={[styles.heading, { color: theme.text }]}>
            {onCancel ? 'Edit business profile' : 'Create business profile'}
          </Text>
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            Add the business identity and GST registration details used by QuoteFlow.
          </Text>

          <View style={styles.fieldContainer}>
            <Text style={[styles.label, { color: theme.text }]}>
              GST registration status *
            </Text>
            <View style={styles.registrationOptions}>
              {REGISTRATION_OPTIONS.map((option) => {
                const selected = form.registrationStatus === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() =>
                      updateField('registrationStatus', option.value)
                    }
                    style={[
                      styles.registrationOption,
                      {
                        backgroundColor: selected
                          ? theme.backgroundSelected
                          : theme.backgroundElement,
                        borderColor: selected ? theme.accent : theme.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.registrationOptionText,
                        { color: selected ? theme.accent : theme.text },
                      ]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {errors.registrationStatus ? (
              <Text style={[styles.error, { color: theme.accent }]}>
                {errors.registrationStatus}
              </Text>
            ) : null}
          </View>

          {PROFILE_FIELDS.map((field) => {
            const required =
              field.key === 'ownerName' ||
              field.key === 'businessName' ||
              field.key === 'address' ||
              (field.key === 'gstin' && isRegistered);
            const label =
              field.key === 'stateCode'
                ? canDeriveStateCode
                  ? `${field.label} (optional when derived from GSTIN)`
                  : `${field.label} *`
                : `${field.label}${required ? ' *' : ' (Optional)'}`;

            return (
              <View key={field.key} style={styles.fieldContainer}>
                <Text style={[styles.label, { color: theme.text }]}>
                  {label}
                </Text>
                <TextInput
                  value={form[field.key]}
                  onChangeText={(value) => updateField(field.key, value)}
                  placeholder={field.placeholder}
                  placeholderTextColor={theme.placeholder}
                  keyboardType={field.keyboardType ?? 'default'}
                  autoCapitalize={field.autoCapitalize ?? 'sentences'}
                  autoCorrect={field.key !== 'gstin'}
                  multiline={field.multiline}
                  textAlignVertical={field.multiline ? 'top' : 'center'}
                  style={[
                    styles.input,
                    {
                      color: theme.text,
                      backgroundColor: theme.backgroundElement,
                      borderColor: errors[field.key]
                        ? theme.accent
                        : theme.border,
                    },
                    field.multiline && styles.multilineInput,
                  ]}
                />
                {errors[field.key] ? (
                  <Text style={[styles.error, { color: theme.accent }]}>
                    {errors[field.key]}
                  </Text>
                ) : null}
              </View>
            );
          })}

          {saveError ? (
            <Text
              accessibilityRole="alert"
              style={[styles.saveError, { color: theme.accent }]}>
              {saveError}
            </Text>
          ) : null}

          <View style={styles.actions}>
            {onCancel ? (
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={onCancel}
                style={[
                  styles.button,
                  styles.cancelButton,
                  { borderColor: theme.outline, backgroundColor: theme.backgroundElement },
                ]}>
                <Text style={[styles.cancelText, { color: theme.text }]}>
                  Cancel
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void handleSubmit()}
              style={[
                styles.button,
                { backgroundColor: theme.accent, opacity: saving ? 0.7 : 1 },
              ]}>
              <Text style={styles.submitText}>
                {saving ? 'Saving...' : 'Save profile'}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  container: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Platform.OS === 'web' ? Spacing.six + Spacing.four : Spacing.five,
    paddingBottom: Spacing.six,
  },
  heading: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: Spacing.one,
  },
  description: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: Spacing.four,
  },
  fieldContainer: {
    marginBottom: Spacing.three,
  },
  label: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: Spacing.two,
  },
  registrationOptions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  registrationOption: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  registrationOptionText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.sans,
    fontSize: 15,
  },
  multilineInput: {
    minHeight: 100,
    paddingTop: Spacing.three,
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    marginTop: Spacing.one,
  },
  saveError: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.two,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  cancelButton: {
    borderWidth: 1,
  },
  cancelText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  submitText: {
    color: '#FFFFFF',
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
});
