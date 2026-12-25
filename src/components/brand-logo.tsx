import { Image, type ImageStyle, type StyleProp } from 'react-native';

type Props = {
  size?: number;
  style?: StyleProp<ImageStyle>;
};

export function BrandLogo({ size = 40, style }: Props) {
  return (
    <Image
      source={require('@/assets/images/quoteflow-logo.png')}
      accessibilityLabel="QuoteFlow logo"
      resizeMode="contain"
      style={[{ width: size, height: size }, style]}
    />
  );
}
