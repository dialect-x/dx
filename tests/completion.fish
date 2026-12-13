set -l repo (path resolve (path dirname (status filename))/..)
source "$repo/tools/test-report.fish"; or exit 1
function _greet_complete --inherit-variable repo
    _dx_complete "$repo/dx" run "$repo/tests/fixtures/completion.dx"
end
complete -c greet -f -k -a '(_greet_complete)'

function check_candidates
    set -l actual (complete -C "$argv[1]")
    set -l expected $argv[2..]
    if test (count $actual) != (count $expected); or test "$actual" != "$expected"
        printf 'Expected [%s], got [%s] for %s\n' "$expected" "$actual" "$argv[1]" >&2
        exit 1
    end
end

check_candidates 'test-report ' list show
check_candidates 'test-report --ver' --version
check_candidates 'test-report --format=n' --format=names
check_candidates 'test-report list --f' --filter --format
check_candidates 'test-report list -- --f'
check_candidates 'test-report list --filter "a b" pro' protocols
check_candidates 'test-report show arg' args
check_candidates 'greet -s ve' 'very formal' 'very casual'
check_candidates 'greet -s very\ f' 'very formal'
check_candidates 'greet --style=lit' '--style=literal $(echo surprise)'

# A failed command must never offer its partial output.
# Tabs and newlines would turn a single choice into extra completions or a description.
function _failed
    printf 'partial\0'
    return 1
end
function _unusual
    printf 'with\ttab\0two\nlines\0with spaces\0'
end
complete -c broken -f -a '(_dx_complete _failed)'
complete -c unusual -f -a '(_dx_complete _unusual)'
check_candidates 'broken '
check_candidates 'unusual ' 'with spaces'
