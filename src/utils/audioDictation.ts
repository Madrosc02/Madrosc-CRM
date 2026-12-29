import { supabase, isSupabaseConfigured } from '../lib/supabase';

export async function transcribeHinglishAudioViaGemini(blob: Blob): Promise<string> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase must be configured for Hinglish Gemini audio transcription.');
  }
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
    body: {
      action: 'transcribe_audio',
      audioBase64: base64,
      mimeType: blob.type || 'audio/webm',
    },
  });
  if (error) throw error;
  return String(data?.transcript || '').trim();
}
