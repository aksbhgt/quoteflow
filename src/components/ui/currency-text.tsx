import type { ComponentProps } from 'react';
import { Text } from 'react-native';

import { Colors } from '@/constants/theme';

type Props = ComponentProps<typeof Text>;

export function CurrencyText({ style, ...props }: Props) {
  return <Text {...props} style={[{ color: Colors.light.money }, style]} />;
}
