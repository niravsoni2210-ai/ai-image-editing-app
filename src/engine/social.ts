/** The apps that get their own button after saving, in this order. Only those on the phone are shown. The same list is in AndroidManifest.xml. */
export const SOCIAL = ['com.instagram.android', 'com.instagram.lite', 'com.whatsapp', 'com.whatsapp.w4b', 'com.facebook.katana', 'com.facebook.lite', 'com.google.android.youtube', 'com.facebook.orca', 'com.instagram.barcelona', 'com.snapchat.android', 'org.telegram.messenger', 'com.twitter.android', 'com.zhiliaoapp.musically', 'com.ss.android.ugc.trill', 'com.linkedin.android', 'com.pinterest'];
export interface Post { video: boolean; mime: string; count: number; seconds?: number; tall?: boolean }
/** What a person should know before choosing an app for this file, or nothing. */
export function hint(p: Post, app: string): string {
  if (app === 'com.google.android.youtube' && p.video && p.seconds) return p.seconds > 180 ? 'Longer than 3 minutes, so YouTube makes it a normal video, not a Short.' : p.tall ? '' : 'Wide videos become a normal YouTube video. Shorts are tall or square.';
  if (app === 'com.twitter.android' && p.video && (p.seconds || 0) > 140) return 'Free X accounts take videos up to 2 minutes 20 seconds.';
  return '';
}
/** One type for files of the same kind, as Android asks for it. */
export const sameKind = (ms: string[]) => (new Set(ms).size === 1 ? ms[0] : ms.every((m) => m.startsWith('image/')) ? 'image/*' : ms.every((m) => m.startsWith('video/')) ? 'video/*' : '*/*');
