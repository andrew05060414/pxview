import { Linking } from 'react-native';

// Do not ask canOpenURL first: since Android 11 it answers false for every
// site unless the manifest declares <queries>, while openURL works without it.
const openLink = (url) => Linking.openURL(url).catch(() => {});

export default openLink;
