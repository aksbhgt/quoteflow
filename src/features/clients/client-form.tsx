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

import { Colors, Fonts, Spacing } from '@/constants/theme';
import type { ClientFormData } from './types';
import { validateClientForm } from './validation';

type Props = {
  onSubmit: (data: ClientFormData) => void;
  onCancel: () => void;
  initialValues?: ClientFormData;
  submitLabel?: string;
};

const emptyForm: ClientFormData = {
  name: '',
  phone: '',
  businessName: '',
  email: '',
  gstin: '',
  billingAddress: '',
};

export default function ClientForm({
  onSubmit,
  onCancel,
  initialValues = emptyForm,
  submitLabel = 'Save client',
}: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const [form, setForm] = useState<ClientFormData>(initialValues);
  const [errors, setErrors] = useState<
    Partial<Record<keyof ClientFormData, string>>
  >({});

  function updateField(field: keyof ClientFormData, value: string) {
    setForm((current) => ({ ...current, [field]: value }));

    if (errors[field]) {
      setErrors((current) => ({ ...current, [field]: undefined }));
    }
  }

  function handleSubmit() {
    const validationErrors = validateClientForm(form);
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    onSubmit({
      ...form,
      name: form.name.trim(),
      phone: form.phone.trim(),
      businessName: form.businessName.trim(),
      email: form.email.trim(),
      gstin: form.gstin.trim().toUpperCase(),
      billingAddress: form.billingAddress.trim(),
    });
  }

  const fields: {
    key: keyof ClientFormData;
    label: string;
    placeholder: string;
    required?: boolean;
    keyboardType?: 'default' | 'phone-pad' | 'email-address';
    multiline?: boolean;
    autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  }[] = [
    {
      key: 'name',
      label: 'Client name',
      placeholder: 'Enter full name',
      required: true,
      autoCapitalize: 'words',
    },
    {
      key: 'phone',
      label: 'Phone number',
      placeholder: '10-digit mobile number',
      required: true,
      keyboardType: 'phone-pad',
    },
    {
      key: 'businessName',
      label: 'Business name',
      placeholder: 'Business or company name',
      autoCapitalize: 'words',
    },
    {
      key: 'email',
      label: 'Email address',
      placeholder: 'client@example.com',
      keyboardType: 'email-address',
      autoCapitalize: 'none',
    },
    {
      key: 'gstin',
      label: 'GSTIN',
      placeholder: '15-character GSTIN',
      autoCapitalize: 'characters',
    },
    {
      key: 'billingAddress',
      label: 'Billing address',
      placeholder: 'Enter complete billing address',
      multiline: true,
      autoCapitalize: 'sentences',
    },
  ];

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.container}>
          <Text style={[styles.heading, { color: theme.text }]}>
            {submitLabel === 'Update client' ? 'Edit client' : 'New client'}
          </Text>

          <Text style={[styles.description, { color: theme.textSecondary }]}>
            Enter the client&apos;s contact and billing information.
          </Text>

          {fields.map((field) => (
            <View key={field.key} style={styles.fieldContainer}>
              <Text style={[styles.label, { color: theme.text }]}>
                {field.label}
                {field.required ? ' *' : ' (Optional)'}
              </Text>

              <TextInput
                value={form[field.key]}
                onChangeText={(value) => updateField(field.key, value)}
                placeholder={field.placeholder}
                placeholderTextColor={theme.placeholder}
                keyboardType={field.keyboardType ?? 'default'}
                autoCapitalize={field.autoCapitalize ?? 'sentences'}
                autoCorrect={field.key !== 'email' && field.key !== 'gstin'}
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
          ))}

          <View style={styles.actions}>
            <Pressable
              onPress={onCancel}
              style={[
                styles.button,
                styles.cancelButton,
                { borderColor: theme.outline, backgroundColor: theme.backgroundElement },
              ]}>
              <Text style={[styles.cancelText, { color: theme.accent }]}>
                Cancel
              </Text>
            </Pressable>

            <Pressable
              onPress={handleSubmit}
              style={[styles.button, { backgroundColor: theme.accent }]}>
              <Text style={styles.submitText}>{submitLabel}</Text>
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
    padding: Spacing.three,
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
  input: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.sans,
    fontSize: 15,
    borderRadius: 14,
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
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
    marginBottom: Spacing.five,
  },
  button: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    borderRadius: 14,
  },
  cancelButton: {
    borderWidth: 1,
    borderRadius: 14,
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
