# Register a trusted executable or a launcher plus script as fixed arguments.
# complete -c greet -f -k -a '(_dx_complete /path/to/greet)'
function _dx_complete
    set -l words (commandline -pcx)
    set -l prefix (commandline -ct | string unescape)
    set -l candidates ($argv --dx-complete $words[2..] "$prefix" 2>/dev/null | string split0)
    test $pipestatus[1] -eq 0; or return 1
    # Fish treats newlines as separators and tabs as description markers.
    for candidate in $candidates
        string match -qr '[\r\n\t]' -- "$candidate"; or printf '%s\n' "$candidate"
    end
end
