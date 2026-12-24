import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.Base64;

/**
 * Speaks into the device's microphone. Each line that it is told is a piece of sound in base64 (16 kHz, one channel, 16
 * bit), and until there are no more apps hear these in place of what is around the device. It uses the way that Android
 * has for testing apps which listen, as scrcpy uses the one for hearing them. After a change: `bun run build:device`.
 */
public class Speak {
  static final int RATE = 16000;
  /** Those of `MediaRecorder.AudioSource` that are a microphone. */
  static final int[] SOURCES = {0, 1, 5, 6, 7, 9, 10};
  static final int PCM_16BIT = 2;
  static final int CHANNEL_IN_MONO = 16;
  static final int WRITE_NON_BLOCKING = 1;
  static final String POLICY = "android.media.audiopolicy.";

  public static void main(String[] args) {
    try {
      Object track = open();
      Class<?> type = track.getClass();
      type.getMethod("play").invoke(track);
      Method write = type.getMethod("write", byte[].class, int.class, int.class, int.class);
      System.out.println("ready");
      BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
      for (String line; (line = in.readLine()) != null; ) {
        byte[] piece = Base64.getDecoder().decode(line.trim());
        // What there is no room for is left out: it would only make all that follows late.
        write.invoke(track, piece, 0, piece.length, WRITE_NON_BLOCKING);
      }
    } catch (Throwable error) {
      (error instanceof InvocationTargetException ? error.getCause() : error).printStackTrace();
      System.exit(1);
    }
    // Android takes all of it back once this has ended.
    System.exit(0);
  }

  static Object open() throws Exception {
    Class<?> rule = Class.forName(POLICY + "AudioMixingRule");
    Class<?> mix = Class.forName(POLICY + "AudioMix");
    Class<?> policy = Class.forName(POLICY + "AudioPolicy");
    Class<?> context = Class.forName("android.content.Context");
    Class<?> attributes = Class.forName("android.media.AudioAttributes$Builder");
    Class<?> format = Class.forName("android.media.AudioFormat");

    Class<?> rules = Class.forName(POLICY + "AudioMixingRule$Builder");
    Object ruling = rules.getConstructor().newInstance();
    rules.getMethod("setTargetMixRole", int.class).invoke(ruling, rule.getField("MIX_ROLE_INJECTOR").getInt(null));
    int isFrom = rule.getField("RULE_MATCH_ATTRIBUTE_CAPTURE_PRESET").getInt(null);
    for (int source : SOURCES) {
      Object listening = attributes.getConstructor().newInstance();
      attributes.getMethod("setInternalCapturePreset", int.class).invoke(listening, source);
      Object heard = attributes.getMethod("build").invoke(listening);
      rules.getMethod("addMixRule", int.class, Object.class).invoke(ruling, isFrom, heard);
    }

    Class<?> formats = Class.forName("android.media.AudioFormat$Builder");
    Object sound = formats.getConstructor().newInstance();
    formats.getMethod("setEncoding", int.class).invoke(sound, PCM_16BIT);
    formats.getMethod("setSampleRate", int.class).invoke(sound, RATE);
    formats.getMethod("setChannelMask", int.class).invoke(sound, CHANNEL_IN_MONO);

    Class<?> mixes = Class.forName(POLICY + "AudioMix$Builder");
    Object mixing = mixes.getConstructor(rule).newInstance(rules.getMethod("build").invoke(ruling));
    mixes.getMethod("setFormat", format).invoke(mixing, formats.getMethod("build").invoke(sound));
    mixes.getMethod("setRouteFlags", int.class).invoke(mixing, mix.getField("ROUTE_FLAG_LOOP_BACK").getInt(null));
    Object mixed = mixes.getMethod("build").invoke(mixing);

    Class<?> policies = Class.forName(POLICY + "AudioPolicy$Builder");
    Object ruled = policies.getConstructor(context).newInstance((Object) null);
    policies.getMethod("addMix", mix).invoke(ruled, mixed);
    Object made = policies.getMethod("build").invoke(ruled);
    Method register = Class.forName("android.media.AudioManager").getDeclaredMethod("registerAudioPolicyStatic", policy);
    register.setAccessible(true);
    int result = (int) register.invoke(null, made);
    if (result != 0) throw new IllegalStateException("The device does not let its microphone be used: " + result);
    return policy.getMethod("createAudioTrackSource", mix).invoke(made, mixed);
  }
}
