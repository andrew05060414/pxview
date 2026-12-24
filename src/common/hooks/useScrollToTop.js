import { useEffect } from 'react';
import {
  useNavigation,
  useScrollToTop as useNavigationScrollToTop,
} from '@react-navigation/native';
import HAS_LIQUID_GLASS from '../helpers/liquidGlass';

// React Navigation leaves this to the native tab bar, but that only finds a
// list that is the first view of its tab. Ours are often below other tabs or a
// search field.
const useNativeTabScrollToTop = (ref) => {
  const navigation = useNavigation();

  useEffect(() => {
    let tabs = navigation;
    while (tabs && tabs.getState().type !== 'tab') {
      tabs = tabs.getParent();
    }
    return tabs?.addListener('tabPress', ({ data }) => {
      const list = ref.current;
      if (!data.behavior.scrollToTop || !navigation.isFocused()) {
        return;
      }
      if (list?.scrollToOffset) {
        list.scrollToOffset({ offset: 0, animated: true });
      } else {
        list?.scrollTo?.({ y: 0, animated: true });
      }
    });
  }, [navigation, ref]);
};

export default HAS_LIQUID_GLASS
  ? useNativeTabScrollToTop
  : useNavigationScrollToTop;
