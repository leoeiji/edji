import { File, Paths } from 'expo-file-system';

/**
 * Saves cloud speech audio in the cache (ADR 0024). The native player deletes
 * it after playing; the cache is cleared by Android anyway.
 */
export async function saveSpeechAudio(audio: ArrayBuffer): Promise<string> {
  const file = new File(Paths.cache, `speech-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp3`);
  file.create({ overwrite: true });
  await file.write(new Uint8Array(audio));
  return file.uri;
}
