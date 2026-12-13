# Source this file in Fish to use test-report with tab completion.
set -l root (path resolve (path dirname (status filename))/..)
source "$root/tools/dx-completion.fish"
function test-report --inherit-variable root
    "$root/dx" run "$root/tools/test-report.dx" $argv
end
complete -c test-report -f -k -a '(_dx_complete test-report)'
