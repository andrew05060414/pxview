import { Platform } from 'react-native';

// iOS draws its own bars and buttons in glass since version 26.
const HAS_LIQUID_GLASS =
  Platform.OS === 'ios' && parseInt(Platform.Version, 10) >= 26;

export default HAS_LIQUID_GLASS;
