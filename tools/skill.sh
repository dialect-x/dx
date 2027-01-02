# Reads or installs the project skill that ships in the language plugin.
skill_usage() {
  command_help help skill >&2
  exit 2
}

skill_command() (
  local folder=.agents root target= part dir file personal=no
  local source=$repo/plugins/dx-language/skills/dx/SKILL.md
  [[ ${1-} == install || ( $# == 1 && $1 == show ) ]] || skill_usage
  [[ -f $source && ! -L $source && -r $source ]] || { echo 'Missing bundled dX skill.' >&2; exit 1; }
  if [[ $1 == show ]]; then cat "$source"; exit; fi
  shift
  while (( $# )); do
    case $1 in
      --claude|--copilot)
        [[ $folder == .agents ]] || skill_usage
        folder=.${1#--} ;;
      --global)
        [[ -z $target ]] || skill_usage
        [[ ${HOME-} == /* ]] || { echo 'Expected an absolute HOME for --global.' >&2; exit 2; }
        target=$HOME
        personal=yes ;;
      -*|'') skill_usage ;;
      *)
        [[ -z $target ]] || skill_usage
        target=$1 ;;
    esac
    shift
  done
  if [[ $folder == .copilot && $personal == no ]]; then folder=.github; fi
  root=${target:-.}
  [[ -d $root ]] || { echo "Expected a project directory at $root" >&2; exit 1; }

  dir=$root
  for part in "$folder" skills dx; do
    dir=$dir/$part
    if [[ -L $dir ]]; then echo "Refusing to install through link $dir" >&2; exit 1; fi
    if [[ $part != dx && ! -d $dir ]]; then mkdir -- "$dir" || exit 1; fi
  done
  file=$dir/SKILL.md
  if [[ -f $file && ! -L $file ]] && cmp -s "$source" "$file"; then
    echo "The dX skill is up to date at $file"
    exit 0
  fi
  if [[ -e $dir ]]; then
    echo "Refusing to replace an existing skill at $dir" >&2
    echo 'Run dx skill show to review the bundled copy.' >&2
    exit 1
  fi
  mkdir -- "$dir" || exit 1
  set -C
  cat "$source" > "$file" || exit 1
  echo "Installed the dX skill at $file"
)
