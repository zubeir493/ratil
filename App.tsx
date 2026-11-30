import { StatusBar } from 'expo-status-bar';
import { Phase1DebugScreen } from '@/ui/screens/Phase1DebugScreen';

export default function App() {
  return (
    <>
      <Phase1DebugScreen />
      <StatusBar style="light" />
    </>
  );
}
