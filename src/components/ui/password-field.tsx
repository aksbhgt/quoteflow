import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { Colors } from '@/constants/theme';

/** Password input with a show/hide control. The value is never stored here. */
export function PasswordField({ style, ...props }: Omit<TextInputProps, 'secureTextEntry'>) {
  const [visible, setVisible] = useState(false);
  const theme = Colors.light;

  return (
    <View style={styles.wrap}>
      <TextInput
        {...props}
        autoCorrect={false}
        secureTextEntry={!visible}
        style={[style, styles.input]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide password' : 'Show password'}
        onPress={() => setVisible((current) => !current)}
        style={styles.toggle}>
        {/* Drawn with views so no icon dependency is needed. */}
        <View style={[styles.eye, { borderColor: theme.accent }]}>
          <View style={[styles.pupil, { backgroundColor: theme.accent }]} />
        </View>
        {visible ? <View style={[styles.slash, { backgroundColor: theme.accent }]} /> : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative', justifyContent: 'center' },
  input: { paddingRight: 56 },
  toggle: {
    position: 'absolute',
    right: 4,
    top: 0,
    width: 46,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eye: {
    width: 22,
    height: 14,
    borderWidth: 1.8,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pupil: { width: 5, height: 5, borderRadius: 3 },
  slash: {
    position: 'absolute',
    width: 26,
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: '-40deg' }],
  },
});
