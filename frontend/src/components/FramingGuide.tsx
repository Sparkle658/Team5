import { theme } from '../theme';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { StyleSheet, View } from 'react-native';
import type { CaptureReferenceMode } from '../lib/capture-protocol';

type Props = { facing?: 'left' | 'right'; referenceMode?: CaptureReferenceMode; view?: 'side' | 'front'; side?: 'left' | 'right' };

export function FramingGuide({ facing = 'right', referenceMode = 'none', view = 'side', side = 'right' }: Props) {
  if (view === 'front') return <FrontGuide side={side} />;
  const flip = facing === 'left';
  const x = (n: number) => flip ? 100 - n : n;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <Svg width="100%" height="100%" viewBox="0 0 100 177.78" preserveAspectRatio="none">
      <Rect x="5" y="8.9" width="90" height="160" rx="2" fill="none" stroke={theme.camera.guide} strokeWidth="0.5" strokeDasharray="2 2" />
      <Line x1="5" x2="95" y1="88.9" y2="88.9" stroke={theme.camera.guideReference} strokeWidth="0.35" strokeDasharray="2 2" />
      <Circle cx={x(35)} cy="65" r="7" fill="none" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Line x1={x(35)} x2={x(35)} y1="74" y2="88.9" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Line x1={x(35)} x2={x(35)} y1="88.9" y2="117.5" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Circle cx={x(35)} cy="88.9" r="2" fill={theme.camera.guide} />
      <Path d={`M ${x(27)} 95 Q ${x(23)} 108 ${x(29)} 117.5 L ${x(43)} 117.5 Q ${x(48)} 108 ${x(43)} 95`} fill="none" stroke={theme.camera.guide} strokeWidth="0.6" />
      {referenceMode === 'aruco_pair' && <>
        <Rect x={x(35) - 2} y="98" width="4" height="4" fill="none" stroke={theme.camera.guideReference} strokeWidth="0.5" />
        <Rect x={x(35) - 2} y="110" width="4" height="4" fill="none" stroke={theme.camera.guideReference} strokeWidth="0.5" />
        <SvgText x={x(52)} y="101.5" textAnchor="middle" fill={theme.camera.text} fontSize="3.4">ID 0 위</SvgText>
        <SvgText x={x(52)} y="113.5" textAnchor="middle" fill={theme.camera.text} fontSize="3.4">ID 1 아래</SvgText>
      </>}
      <Path d={`M ${x(35)} 139 Q ${x(93)} 120 ${x(85)} 80 Q ${x(75)} 40 ${x(35)} 30`} fill="none" stroke={theme.camera.guideReference} strokeWidth="0.6" strokeDasharray="2 2" />
      <SvgText x="50" y="17" textAnchor="middle" fill={theme.camera.text} fontSize="4">손끝까지 여백 안에</SvgText>
      <SvgText x={x(56)} y="85" textAnchor="middle" fill={theme.camera.text} fontSize="4">어깨 높이</SvgText>
      <SvgText x={x(35)} y="125" textAnchor="middle" fill={theme.camera.text} fontSize="4">아래 갈비뼈까지</SvgText>
      <SvgText x="50" y="162" textAnchor="middle" fill={theme.camera.text} fontSize="3.4">정적 구도 안내 · 실시간 인식 아님</SvgText>
    </Svg>
  </View>;
}

/** Facing the unmirrored rear camera, the person's left arm appears on the right of the screen. */
function FrontGuide({ side }: { side: 'left' | 'right' }) {
  const dir = side === 'left' ? 1 : -1;
  const x = (offset: number) => 50 + offset * dir;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <Svg width="100%" height="100%" viewBox="0 0 100 177.78" preserveAspectRatio="none">
      <Rect x="5" y="8.9" width="90" height="160" rx="2" fill="none" stroke={theme.camera.guide} strokeWidth="0.5" strokeDasharray="2 2" />
      <Line x1="5" x2="95" y1="88.9" y2="88.9" stroke={theme.camera.guideReference} strokeWidth="0.35" strokeDasharray="2 2" />
      <Circle cx="50" cy="65" r="7" fill="none" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Line x1="50" x2="50" y1="72" y2="82" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Line x1="38" x2="62" y1="88.9" y2="88.9" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Circle cx="38" cy="88.9" r="2" fill={theme.camera.guide} />
      <Circle cx="62" cy="88.9" r="2" fill={theme.camera.guide} />
      <Path d="M 40 92 Q 39 110 42 128 L 58 128 Q 61 110 60 92" fill="none" stroke={theme.camera.guide} strokeWidth="0.6" />
      <Line x1={x(-12)} x2={x(-15)} y1="88.9" y2="122" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Line x1={x(12)} x2={x(15)} y1="88.9" y2="122" stroke={theme.camera.guide} strokeWidth="0.8" />
      <Path d={`M ${x(15)} 122 Q ${x(44)} 112 ${x(44)} 88.9 Q ${x(44)} 52 ${x(14)} 32`} fill="none" stroke={theme.camera.guideReference} strokeWidth="0.6" strokeDasharray="2 2" />
      <SvgText x="50" y="17" textAnchor="middle" fill={theme.camera.text} fontSize="4">머리 위 손끝까지 여백 안에</SvgText>
      <SvgText x={x(-30)} y="85" textAnchor="middle" fill={theme.camera.text} fontSize="4">어깨 높이</SvgText>
      <SvgText x={x(32)} y="132" textAnchor="middle" fill={theme.camera.text} fontSize="4">측정할 팔</SvgText>
      <SvgText x="50" y="140" textAnchor="middle" fill={theme.camera.text} fontSize="4">카메라를 정면으로</SvgText>
      <SvgText x="50" y="162" textAnchor="middle" fill={theme.camera.text} fontSize="3.4">정적 구도 안내 · 실시간 인식 아님</SvgText>
    </Svg>
  </View>;
}
