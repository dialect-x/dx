# Source this file in Bash to use test-report with tab completion.
_dx_report_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source "$_dx_report_root/tools/dx-completion.bash"
test-report() {
  "$_dx_report_root/dx" run "$_dx_report_root/tools/test-report.dx" "$@"
}
_dx_report_complete() { _dx_complete test-report; }
complete -F _dx_report_complete test-report
