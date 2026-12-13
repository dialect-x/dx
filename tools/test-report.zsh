# Source after compinit to use test-report with tab completion.
_dx_report_root=${${(%):-%x}:A:h:h}
source "$_dx_report_root/tools/dx-completion.zsh"
test-report() {
  "$_dx_report_root/dx" run "$_dx_report_root/tools/test-report.dx" "$@"
}
_dx_report_complete() { _dx_complete test-report; }
compdef _dx_report_complete test-report
