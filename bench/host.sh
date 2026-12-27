# Records the host for both benchmark drivers.
os=${OSTYPE%%[-0-9]*}
arch=$(uname -m)
if [[ $os == darwin ]]; then
  cpu=$(sysctl -n machdep.cpu.brand_string)
else
  cpu=$(awk -F ':[[:space:]]*' '/^(model name|Hardware)[[:space:]]*:/ {print $2; exit}' /proc/cpuinfo)
fi
# Linux ARM64 guests can omit both a model name and a hardware description.
cpu=${cpu:-$arch}
