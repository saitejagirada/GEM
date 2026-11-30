import { registerRootComponent } from 'expo';
// Register OS background-fetch task at module load time so Android WorkManager
// and iOS BGAppRefreshTask can deliver GeM notifications even when the app is closed.
import './services/NativeDailyNotifications';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a bare React Native process,
// the environment is set up appropriately.
registerRootComponent(App);
