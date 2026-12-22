#!/usr/bin/env bash
# Shared helper to ensure Java 17+ is active for Android sdkmanager / Gradle.

_java_major_version() {
  local java_bin="$1"
  local ver
  ver="$("$java_bin" -version 2>&1 | head -n 1 | sed -E 's/.*"([0-9]+)(\.([0-9]+))?.*".*/\1/')"
  if [[ "$ver" == "1" ]]; then
    # Legacy format like "1.8.0_503"
    "$java_bin" -version 2>&1 | head -n 1 | sed -E 's/.*"1\.([0-9]+)\..*".*/\1/'
  else
    echo "${ver:-0}"
  fi
}

ensure_android_java17() {
  if command -v java >/dev/null 2>&1; then
    local cur
    cur="$(_java_major_version "$(command -v java)")"
    if [[ "$cur" =~ ^[0-9]+$ ]] && [[ "$cur" -ge 17 ]]; then
      return 0
    fi
  fi

  local candidate
  for candidate in \
    /usr/lib/jvm/java-17-openjdk \
    /usr/lib/jvm/java-17* \
    /usr/lib/jvm/java-21-openjdk \
    /usr/lib/jvm/java-21* \
    /usr/lib/jvm/java-openjdk \
    /opt/android-studio/jbr \
    "$HOME/android-studio/jbr"
  do
    if [[ -x "$candidate/bin/java" ]]; then
      local maj
      maj="$(_java_major_version "$candidate/bin/java")"
      if [[ "$maj" =~ ^[0-9]+$ ]] && [[ "$maj" -ge 17 ]]; then
        export JAVA_HOME="$candidate"
        export PATH="$JAVA_HOME/bin:$PATH"
        echo "==> Using JDK $maj at $JAVA_HOME"
        return 0
      fi
    fi
  done

  return 1
}
