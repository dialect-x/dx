(module
  (type $start (func (result i32))) (type $k (cont $start))
  (type $reply (func (param i64) (result i32))) (type $rest (cont $reply))
  (tag $pause (result i64)) (tag $failed (param i32 i64)) (tag $other)
  (tag $again)
  (func $work (type $start)
    block $caught (result i32 i64)
      try_table (catch $failed $caught)
        suspend $pause i32.wrap_i64 return
      end unreachable
    end
    i32.wrap_i64 i32.add suspend $again)
  (elem declare func $work)
  (func (export "caught0") (type $start) (local $saved (ref $rest))
    block $paused (result (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $paused) return
    end local.set $saved
    block $next (result (ref $k))
      i32.const 40 i64.const 2 local.get $saved resume_throw $rest $failed (on $again $next) return
    end resume $k)
  (func (export "twice0") (type $start) (local $saved (ref $rest))
    block $paused (result (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $paused) return
    end local.set $saved
    block $next (result (ref $k))
      i32.const 40 i64.const 2 local.get $saved resume_throw $rest $failed (on $again $next) return
    end drop i64.const 0 local.get $saved resume $rest)
  (func (export "caught1") (type $start) (local $saved (ref $rest))
    block $paused (result (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $paused) return
    end local.set $saved
    block $next (result (ref $k))
      block $got (result (ref exn))
        try_table (catch_all_ref $got) i32.const 40 i64.const 2 throw $failed end
        unreachable
      end local.get $saved resume_throw_ref $rest (on $again $next) return
    end resume $k)
  (func (export "twice1") (type $start) (local $saved (ref $rest))
    block $paused (result (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $paused) return
    end local.set $saved
    block $next (result (ref $k))
      block $got (result (ref exn))
        try_table (catch_all_ref $got) i32.const 40 i64.const 2 throw $failed end
        unreachable
      end local.get $saved resume_throw_ref $rest (on $again $next) return
    end drop i64.const 0 local.get $saved resume $rest)
  (func (export "escape") (type $start) (local $saved (ref $rest))
    block $paused (result (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $paused) return
    end local.set $saved
    local.get $saved resume_throw $rest $other)
  (func (export "nullExn") (type $start) (local $saved (ref $rest))
    block $paused (result (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $paused) return
    end local.set $saved
    ref.null exn local.get $saved resume_throw_ref $rest))
