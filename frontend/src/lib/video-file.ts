import * as FS from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import type { LocalVideo } from './types';
export async function preserveVideo(asset: { uri: string; name: string; mimeType?: string; size?: number }, maxBytes = 200 * 1024 * 1024): Promise<LocalVideo> {
  const ext = asset.name.split('.').pop()?.toLowerCase();
  if (!ext || !['mp4', 'mov', 'm4v'].includes(ext)) throw new Error('MP4, MOV, M4V 영상만 선택할 수 있어요.');
  const info = await FS.getInfoAsync(asset.uri);
  if (!info.exists) throw new Error('선택한 파일을 읽을 수 없어요. 다시 선택해 주세요.');
  const size = asset.size ?? (info.isDirectory ? 0 : info.size);
  if (!size || size > maxBytes) throw new Error('영상은 0바이트보다 크고 200MiB 이하여야 해요.');
  if (!FS.documentDirectory) throw new Error('앱 저장소를 사용할 수 없어요.');
  const folder = `${FS.documentDirectory}record-drafts/`; await FS.makeDirectoryAsync(folder, { intermediates: true });
  const requestId = Crypto.randomUUID(); const uri = `${folder}${requestId}.${ext}`;
  await FS.copyAsync({ from: asset.uri, to: uri });
  return { uri, name: asset.name, size, mimeType: asset.mimeType || (ext === 'mov' ? 'video/quicktime' : 'video/mp4'), requestId, capturedAt: new Date().toISOString() };
}
