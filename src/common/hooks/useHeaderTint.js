import { createContext, useContext } from 'react';
import { useTheme } from 'react-native-paper';

// Set by a header that does not have the colors of the theme.
export const HeaderTintContext = createContext(undefined);

// Color of the text and the icons in a header.
const useHeaderTint = () => {
  const theme = useTheme();
  return useContext(HeaderTintContext) ?? theme.colors.headerTint ?? '#fff';
};

export default useHeaderTint;
