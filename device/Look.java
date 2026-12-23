import java.io.File;
import java.lang.reflect.Method;
import java.util.concurrent.TimeoutException;

/**
 * Writes what is on the screen as `uiautomator dump` does, with the classes of that program, which every device has.
 * That one gives up when the screen is never at rest for a second, as with a clock or a film on it. This one waits a
 * little, and reads it as it is then. After a change: `bun run build:device`.
 */
public class Look {
  static final long REST_MS = 400;
  static final long LONGEST_MS = 2500;
  static final int TRIES = 20;

  public static void main(String[] args) throws Exception {
    int code = 0;
    Class<?> shell = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
    Object wrapper = shell.getConstructor().newInstance();
    shell.getMethod("connect").invoke(wrapper);
    try {
      Object automation = shell.getMethod("getUiAutomation").invoke(wrapper);
      Class<?> type = automation.getClass();
      try {
        type.getMethod("waitForIdle", long.class, long.class).invoke(automation, REST_MS, LONGEST_MS);
      } catch (java.lang.reflect.InvocationTargetException error) {
        if (!(error.getCause() instanceof TimeoutException)) throw error;
      }
      // Between two windows there is none for a moment.
      Object root = null;
      for (int i = 0; i < TRIES && root == null; i++) {
        root = type.getMethod("getRootInActiveWindow").invoke(automation);
        if (root == null) Thread.sleep(100);
      }
      if (root == null) System.out.println("nothing");
      else write(root, Integer.parseInt(args[0]), Integer.parseInt(args[1]), Integer.parseInt(args[2]));
    } catch (Throwable error) {
      error.printStackTrace();
      code = 1;
    } finally {
      shell.getMethod("disconnect").invoke(wrapper);
    }
    System.out.flush();
    // Threads of the connection would keep it from ending.
    System.exit(code);
  }

  /** The place of the size and the turn among the numbers has changed between versions of Android, not their order. */
  static void write(Object root, int rotation, int width, int height) throws Exception {
    Class<?> dumper = Class.forName("com.android.uiautomator.core.AccessibilityNodeInfoDumper");
    for (Method method : dumper.getMethods()) {
      if (!method.getName().equals("dumpWindowToFile") || method.getParameterTypes().length != 5) continue;
      method.invoke(null, root, new File("/proc/self/fd/1"), rotation, width, height);
      return;
    }
    throw new NoSuchMethodException("dumpWindowToFile");
  }
}
