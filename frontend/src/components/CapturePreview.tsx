import { theme } from '../theme';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

/** Replaces only the placeholder video inside the original recording result. */
export function CapturePreview({ uri }: { uri: string }) {
  const [error, setError] = useState('');
  const player = useVideoPlayer(uri);
  useEffect(() => {
    const listener = player.addListener('statusChange', event => {
      if (event.status === 'error') setError('이 영상의 미리보기를 재생할 수 없어요.');
      if (event.status === 'readyToPlay') setError('');
    });
    if (player.status === 'error') setError('이 영상의 미리보기를 재생할 수 없어요.');
    return () => listener.remove();
  }, [player]);
  return <View style={styles.frame}>
    <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
    {!!error && <Text style={styles.error}>{error}</Text>}
  </View>;
}
const styles = StyleSheet.create({
  frame: { height: 288, overflow: 'hidden', borderRadius: theme.radius[32], backgroundColor: theme.camera.background },
  error: { color: theme.feedback.errorOnDark, padding: theme.space[16], backgroundColor: theme.camera.background },
});
