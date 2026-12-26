import 'react-native';

// react-native-web renders `dataSet` as data-* attributes; global.css styles them.
declare module 'react-native' {
  interface ViewProps {
    dataSet?: Record<string, string>;
  }
}
