import { StyleSheet, Text, View, useColorScheme } from 'react-native';

import { Colors, Fonts, MaxContentWidth, Spacing } from '@/constants/theme';

type Props = {
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
};

export default function SectionScreen({
  title,
  description,
  emptyTitle,
  emptyDescription,
}: Props) {
  const scheme = useColorScheme();
  const theme = Colors[scheme === 'dark' ? 'dark' : 'light'];

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.content}>
        <Text style={[styles.heading, { color: theme.text }]}>
          {title}
        </Text>

        <Text style={[styles.description, { color: theme.textSecondary }]}>
          {description}
        </Text>

        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.outlineSoft,
            },
          ]}>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>
            {emptyTitle}
          </Text>
          <Text style={[styles.emptyDescription, { color: theme.textSecondary }]}>
            {emptyDescription}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: Spacing.three,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingTop: Spacing.five,
  },
  heading: {
    fontFamily: Fonts.sans,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: Spacing.two,
  },
  description: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: Spacing.five,
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.four,
    alignItems: 'center',
  },
  emptyTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: '600',
    marginBottom: Spacing.one,
  },
  emptyDescription: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
