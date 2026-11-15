import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { authenticatedMediaSource } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { Analysis, AngleObservation, PainOnset } from '../lib/types';
import { theme } from '../theme';
import { Button } from './ui';

type Props = {
  uri: string;
  videoId?: string;
  analysis?: Analysis | null;
  onset?: PainOnset | null;
  observation?: AngleObservation | null;
  timelineVerified?: boolean;
  onChange?: (onset: PainOnset | null) => void;
  painFree?: boolean;
  onResponse?: (response: 'none' | 'unknown') => void;
  disabled?: boolean;
};

/** Patient recall and server angle estimates remain separate records. */
export function PainOnsetReview({ uri, videoId, onset, observation, timelineVerified = false, onChange, painFree = false, onResponse, disabled = false }: Props) {
  const { scopeKey } = useAuth();
  // A new account must rebuild the Authorization header even when the URI is identical.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const source = useMemo(() => ({ ...authenticatedMediaSource(uri), useCaching: false }), [uri, scopeKey]);
  const player = useVideoPlayer(source, p => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.1;
    p.seekTolerance = { toleranceBefore: 0, toleranceAfter: 0 };
  });
  const [duration, setDuration] = useState(() => player.duration);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'edit' | 'review' | 'done'>(() => (onset && onset.video_id === videoId) || painFree ? 'done' : 'edit');
  const selected = onset?.video_id === videoId ? onset : null;

  useEffect(() => {
    const loaded = player.addListener('sourceLoad', event => setDuration(event.duration));
    const status = player.addListener('statusChange', event => {
      if (event.status === 'error') setError('영상 재생에 실패했어요. 다시 열어 주세요.');
      if (event.status === 'readyToPlay') { setError(''); setDuration(player.duration); }
    });
    return () => { loaded.remove(); status.remove(); };
  }, [player]);

  const seek = (seconds: number) => {
    player.pause();
    const next = Math.max(0, Math.min(seconds, player.duration || duration));
    player.seekBy(next - player.currentTime);
  };
  const mark = () => {
    if (!videoId || !timelineVerified || !onChange || disabled || error || !(player.duration > 0)) return;
    player.pause();
    // Read the native player's position, not a possibly delayed React time event.
    const seconds = Math.max(0, Math.min(player.currentTime, player.duration, 60));
    onChange({ video_id: videoId, time_s: seconds, source: 'video_review', reported_at: new Date().toISOString() });
    setMode('review');
  };
  const edit = () => {
    if (selected && duration > 0 && !error) seek(selected.time_s);
    setMode('edit');
  };
  const respondNoPain = () => {
    if (!onResponse || disabled) return;
    player.pause();
    onResponse('none');
    setMode('done');
  };
  const collapsed = !!onChange && mode === 'done';
  return <View style={styles.card}>
    <Text style={styles.title}>통증 시작 구간</Text>
    {onChange && !collapsed && <Text style={styles.text}>영상을 보며 처음 아팠던 순간에 멈춰 주세요.</Text>}
    {!collapsed && <View style={styles.video}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
    </View>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {onChange && mode === 'edit' && <Button title="통증 시작 시점 저장" onPress={mark} disabled={disabled || !videoId || !timelineVerified || !!error || duration <= 0} />}
    {onChange && videoId && !timelineVerified && <Text style={styles.error}>영상 시간 확인에 실패했어요. 같은 파일을 다시 업로드해 주세요.</Text>}
    {selected && <>
      <Text style={styles.text}>선택한 시점 {selected.time_s.toFixed(2)}초{!onChange && observation?.angle_reference === 'external_rotation_2d' ? ` · 외회전 추정각 ${observation.status === 'available' && observation.angle_deg != null ? `${observation.angle_deg.toFixed(1)}°` : '측정 불가'}` : ''}</Text>
      {onChange && mode === 'review' && <View style={styles.row}>
        <View style={styles.action}><Button title="수정하기" secondary onPress={edit} disabled={disabled} /></View>
        <View style={styles.action}><Button title="선택 완료" onPress={() => { player.pause(); setMode('done'); }} disabled={disabled} /></View>
      </View>}
      {!onChange && <Pressable accessibilityRole="button" disabled={!!error || duration <= 0} onPress={() => seek(selected.time_s)} style={styles.seek}><Text style={styles.link}>표시한 순간으로 이동</Text></Pressable>}
    </>}
    {collapsed && <Button title="수정하기" secondary onPress={edit} disabled={disabled} />}
    {onResponse && (!collapsed || painFree) && <Pressable accessibilityRole="button" accessibilityState={{ selected: painFree }} disabled={disabled} onPress={respondNoPain} style={[styles.seek, painFree && styles.selected]}><Text style={styles.link}>통증 없었어요</Text></Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  card: { gap: theme.space[12], padding: theme.space[16], borderRadius: theme.radius[16], backgroundColor: theme.surface.card },
  title: { color: theme.text.primary, fontSize: theme.fontSize[15], fontWeight: theme.fontWeight[600] },
  text: { color: theme.text.secondary, fontSize: theme.fontSize[13], lineHeight: theme.lineHeight[20] },
  video: { height: 288, overflow: 'hidden', borderRadius: theme.radius[16], backgroundColor: theme.camera.background },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: theme.space[8] },
  action: { flex: 1, minWidth: 110 },
  seek: { minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.space[4] },
  selected: { backgroundColor: theme.action.soft, borderRadius: theme.radius[12], paddingHorizontal: theme.space[12] },
  link: { color: theme.action.primary, fontSize: theme.fontSize[13] },
  error: { color: theme.feedback.error.color, fontSize: theme.fontSize[13] },
});
