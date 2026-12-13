///|
/// Keep patterns independent of Wasm layouts.
/// Only symbolic signature checks and type queries need to turn open types into actual type indices.
#derive(Eq)
priv enum ReceiverHead {
  Named(String)
  Callback
  // Results follow inputs in the child list.
  // Keep their count in the head so a value parameter can never bind an entire result vector.
  Native(NativeReceiver, Int32)
}

///|
#derive(Eq)
priv enum NativeReceiver {
  Function
  Continuation
}

///|
priv enum ReceiverTerm {
  Param(Int32)
  Closed(ValueType)
  Apply(ReceiverHead, Array[ReceiverTerm])
}

///|
priv struct ReceiverPattern {
  terms : Array[ReceiverTerm]
  count : Int32
  whole : Bool
}

///|
fn ReceiverPattern::new(
  terms : Array[ReceiverTerm],
  count : Int32,
) -> ReceiverPattern {
  let whole = terms.length() == count && terms.all(t => t is Param(_))
  { terms, count, whole, }
}

///|
/// Unpack a signature here whether it is the receiver or a nested argument.
fn TypeEnv::receiver_parts(
  self : TypeEnv,
  ty : ValueType,
) -> (ReceiverHead, Array[ValueType])? {
  match ty {
    ClosureType(i, _) => Some((Callback, self.signatures[i]))
    NativeRef(i, _) | Continuation(i, _) => {
      let kind : NativeReceiver = if ty is NativeRef(_, _) {
        Function
      } else {
        Continuation
      }
      let parts = self.native_signatures[i]
      if parts is [.. inputs, ResultVector(results)] {
        Some((Native(kind, results.length()), [..inputs, ..results]))
      } else {
        Some((Native(kind, 1), parts))
      }
    }
    _ => self.impl_application(ty).map(pair => (Named(pair.0), pair.1))
  }
}

///|
/// Only follow type arguments, never record fields or enum payloads.
/// Concrete aliases and open patterns must expose the same constructors.
fn TypeEnv::closed_receiver(self : TypeEnv, ty : ValueType) -> ReceiverTerm {
  match self.receiver_parts(ty) {
    Some((name, args)) =>
      Apply(name, args.map(arg => self.closed_receiver(arg)))
    None => Closed(ty)
  }
}

///|
fn TypeEnv::receiver_application(
  self : TypeEnv,
  head : ReceiverHead,
  args : Array[ValueType],
) -> ValueType raise CompileError {
  match head {
    Named("Nullable") => args[0].nullable_type()
    Callback => self.closure_type(args)
    Native(kind, count) => {
      let parts = if count == 1 {
        args
      } else {
        let split = args.length() - count
        [..args[:split], ResultVector(args[split:].to_owned())]
      }
      match kind {
        Function => self.native_type(parts)
        Continuation => self.continuation_type(self.native_index(parts))
      }
    }
    Named("array/T") => self.array_type(args[0])
    Named(name) => self.instantiate_nominal(name, self.templates[name], args)
  }
}

///|
fn ReceiverPattern::slots(
  self : ReceiverPattern,
  env : TypeEnv,
  params : Array[ValueType],
) -> Array[ValueType] raise CompileError {
  if self.whole {
    return params
  }
  fn resolve(term : ReceiverTerm) -> ValueType raise CompileError {
    match term {
      Param(i) => params[i]
      Closed(ty) => ty
      Apply(name, args) => env.receiver_application(name, args.map(resolve))
    }
  }
  self.terms.map(resolve)
}

///|
fn ReceiverPattern::arguments(
  self : ReceiverPattern,
  args : Array[ValueType],
  application : (ValueType) -> (ReceiverHead, Array[ValueType])?,
) -> Array[ValueType]? {
  if self.whole {
    return Some(args)
  }
  let params = []
  fn bind(term : ReceiverTerm, actual : ValueType) -> Bool {
    match term {
      Param(i) if i == params.length() => {
        params.push(actual)
        true
      }
      Param(i) => params[i] == actual
      Closed(ty) => ty == actual
      Apply(name, children) => {
        guard application(actual) is Some((family, args)) &&
          family == name &&
          args.length() == children.length() else {
          return false
        }
        for i, child in children {
          if !bind(child, args[i]) {
            return false
          }
        }
        true
      }
    }
  }
  for i, term in self.terms {
    if !bind(term, args[i]) {
      return None
    }
  }
  Some(params)
}

///|
/// Overlap is symmetric.
/// Give the two declarations independent variables and look for one finite substitution satisfying all positions at once.
fn ReceiverPattern::overlaps(
  self : ReceiverPattern,
  other : ReceiverPattern,
) -> Bool {
  if self.whole || other.whole {
    return true
  }
  let links : Array[ReceiverTerm?] = Array::make(self.count + other.count, None)
  fn shift(term : ReceiverTerm) -> ReceiverTerm {
    match term {
      Param(i) => Param(self.count + i)
      Closed(_) => term
      Apply(name, args) => Apply(name, args.map(shift))
    }
  }
  fn resolve(term : ReceiverTerm) -> ReceiverTerm {
    if term is Param(i) && links[i] is Some(next) {
      let target = resolve(next)
      links[i] = Some(target)
      target
    } else {
      term
    }
  }
  // Each variable is bound at most once.
  // Mark visited variables with that binding's index so shared subterms are checked once per occurs check.
  let visited = Array::make(links.length(), -1)
  fn occurs(i : Int32, term : ReceiverTerm) -> Bool {
    if term is Param(j) {
      if visited[j] == i {
        return false
      }
      visited[j] = i
    }
    match resolve(term) {
      Param(j) => i == j
      Closed(_) => false
      Apply(_, args) => args.any(arg => occurs(i, arg))
    }
  }
  // Links only gain constraints.
  // Once two variables unify, all later comparisons of that pair can reuse the result.
  let compared = Set([])
  fn unify(left : ReceiverTerm, right : ReceiverTerm) -> Bool {
    if left is Param(i) && right is Param(j) {
      if i == j || compared.contains((i, j)) {
        return true
      }
      compared.insert((i, j))
    }
    match (resolve(left), resolve(right)) {
      (Param(i), Param(j)) if i == j => true
      (Param(i), term) | (term, Param(i)) => {
        if occurs(i, term) {
          return false
        }
        links[i] = Some(term)
        true
      }
      (Closed(a), Closed(b)) => a == b
      (Apply(a, xs), Apply(b, ys)) if a == b && xs.length() == ys.length() => {
        for i, x in xs {
          if !unify(x, ys[i]) {
            return false
          }
        }
        true
      }
      _ => false
    }
  }
  for i, term in self.terms {
    if !unify(term, shift(other.terms[i])) {
      return false
    }
  }
  true
}

///|
fn Form::mentions_receiver_param(self : Form, names : Array[String]) -> Bool {
  match self {
    Symbol(name) => names.contains(name)
    List(parts) => parts.any(part => part.mentions_receiver_param(names))
    _ => false
  }
}

///|
/// First occurrences bind parameters in declaration order.
/// Later occurrences constrain the receiver without adding method or associated type arguments.
fn TypeEnv::impl_pattern(
  self : TypeEnv,
  head : Form,
  annotation : Form,
  names : Array[String],
) -> (String, ReceiverPattern, Array[ValueType])? raise CompileError {
  let annotation = if annotation is List([Symbol(name), ..]) &&
    !names.is_empty() &&
    self.aliases.contains(name) {
    self.validate_annotation(annotation, names)
    self.expand_outer_aliases(annotation, names)
  } else {
    annotation
  }
  let (family, written) = match annotation {
    Symbol(name) if name == "array/T" || self.templates.contains(name) =>
      (name, None)
    List([Symbol("->" | "FnRef" | "cont/T" as name), ..]) if !names.is_empty() =>
      (name, Some([annotation][:]))
    List([Symbol("Nullable"), .. args]) if !names.is_empty() => {
      self.validate_annotation(annotation, names)
      ("Nullable", Some(args))
    }
    List([Symbol(name), .. args]) if !names.is_empty() &&
      (name == "array/T" || self.templates.contains(name)) => (name, Some(args))
    _ => return None
  }
  let formal = self.family_params(family)
  let params = (if names.is_empty() { formal } else { names }).map(p => {
    ValueType::Rigid(p)
  })
  let count = match written {
    None => params.length()
    Some(args) => args.length()
  }
  if count != formal.length() {
    raise associated_type_error(
      self.privacy.documents,
      head,
      "expected \{formal.length()} receiver type parameter" +
      (if formal.length() == 1 { "" } else { "s" }) +
      ", got \{count}",
    )
  }
  guard written is Some(args) else {
    let terms = params.mapi((i, _) => ReceiverTerm::Param(i))
    return Some((family, ReceiverPattern::new(terms, params.length()), params))
  }
  let mut next = 0
  fn parse(arg : Form) -> ReceiverTerm raise CompileError {
    if arg is List([Symbol(name) as token, .. args]) {
      if name == "->" {
        guard !args.is_empty() else { raise InvalidFunction }
        return Apply(Callback, args.map(parse))
      }
      if name is ("FnRef" | "cont/T") {
        let kind : NativeReceiver = if name == "FnRef" {
          Function
        } else {
          Continuation
        }
        guard args is [.. inputs, result] else { raise InvalidFunction }
        if result.native_results_slot(name, inputs.length(), args.length())
          is Some(results) {
          let terms = inputs.map(parse)
          terms.append(results.map(parse))
          return Apply(Native(kind, results.length()), terms)
        }
        return Apply(Native(kind, 1), args.map(parse))
      }
      if name == "Nullable" {
        // Require a reference constructor even in marker-only implementations.
        self.validate_annotation(arg, names)
        return Apply(Named(name), [parse(args[0])])
      }
      if name == "array/T" {
        guard args.length() == 1 else { raise WrongArity(name, 1) }
        return Apply(Named(name), [parse(args[0])])
      }
      if self.templates.contains(name) {
        ignore(self.template_for(name, args.length(), token~))
        return Apply(Named(name), args.map(parse))
      }
      if self.aliases.contains(name) {
        self.validate_annotation(arg, names)
        return parse(self.expand_outer_aliases(arg, names))
      }
    }
    if arg is Symbol(name) && names.search(name) is Some(index) {
      guard index <= next else {
        raise associated_type_error(
          self.privacy.documents,
          arg,
          "receiver parameters must first appear in :params order",
        )
      }
      if index == next {
        next += 1
      }
      Param(index)
    } else {
      if arg.mentions_receiver_param(names) {
        raise associated_type_error(
          self.privacy.documents,
          arg,
          "unsupported type constructor around a receiver parameter",
        )
      }
      self.closed_receiver(self.parse_type(arg))
    }
  }
  let terms = args.map(parse)
  if next != names.length() {
    raise associated_type_error(
      self.privacy.documents,
      head,
      "expected receiver parameter '\{names[next]}' in the pattern",
    )
  }
  Some((family, ReceiverPattern::new(terms, params.length()), params))
}

///|
fn TypeEnv::receiver_type(
  self : TypeEnv,
  name : String,
  pattern : ReceiverPattern,
  params : Array[ValueType],
) -> ValueType raise CompileError {
  let slots = pattern.slots(self, params)
  if name is ("->" | "FnRef" | "cont/T") {
    slots[0]
  } else {
    self.receiver_application(Named(name), slots)
  }
}
