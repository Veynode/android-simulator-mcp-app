# Builds look.jar and speak.jar. Needs a JDK in JAVA_HOME and the SDK's command-line tools in ANDROID_HOME.
set -e
cd "$(dirname "$0")"
classes=$(mktemp -d)
"$JAVA_HOME/bin/javac" --release 8 -Xlint:-options -d "$classes" Look.java Speak.java
for name in Look Speak; do
  jar=$(echo "$name" | tr '[:upper:]' '[:lower:]').jar
  "$ANDROID_HOME/cmdline-tools/latest/bin/d8" --release --min-api 21 --output "$jar" "$classes/$name.class"
done
rm -r "$classes"
