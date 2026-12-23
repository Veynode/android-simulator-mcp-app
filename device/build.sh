# Builds look.jar. Needs a JDK in JAVA_HOME and the SDK's command-line tools in ANDROID_HOME.
set -e
cd "$(dirname "$0")"
classes=$(mktemp -d)
"$JAVA_HOME/bin/javac" --release 8 -Xlint:-options -d "$classes" Look.java
"$ANDROID_HOME/cmdline-tools/latest/bin/d8" --release --min-api 21 --output look.jar "$classes/Look.class"
rm -r "$classes"
