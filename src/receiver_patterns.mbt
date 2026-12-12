///|
/// Keep patterns independent of Wasm layouts. Only symbolic signature checks
/// and type queries need to turn open array types into actual type indices.
priv enum ReceiverTerm {
  Param(Int32)
  Closed(ValueType)
  ArrayOf(ReceiverTerm)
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
/// Normalize closed aliases so a fixed array and a written array have the
/// same structure for matching and overlap checks.
fn TypeEnv::closed_receiver(self : TypeEnv, ty : ValueType) -> ReceiverTerm {
  match ty {
    ArrayType(index, _) =>
      ArrayOf(self.closed_receiver(self.array_elements[index]))
    _ => Closed(ty)
  }
}

///|
fn ReceiverPattern::slots(
  self : ReceiverPattern,
  env : TypeEnv,
  params : Array[ValueType],
) -> Array[ValueType] {
  if self.whole {
    return params
  }
  fn resolve(term : ReceiverTerm) -> ValueType {
    match term {
      Param(i) => params[i]
      Closed(ty) => ty
      ArrayOf(inner) => env.array_type(resolve(inner))
    }
  }
  self.terms.map(resolve)
}

///|
fn ReceiverPattern::arguments(
  self : ReceiverPattern,
  args : Array[ValueType],
  elements : Array[ValueType],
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
      ArrayOf(inner) =>
        actual is ArrayType(index, _) && bind(inner, elements[index])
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
/// Overlap is symmetric. Give the two declarations independent variables
/// and look for one finite substitution satisfying all positions at once.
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
      ArrayOf(inner) => ArrayOf(shift(inner))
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
  fn occurs(i : Int32, term : ReceiverTerm) -> Bool {
    match resolve(term) {
      Param(j) => i == j
      Closed(_) => false
      ArrayOf(inner) => occurs(i, inner)
    }
  }
  fn unify(left : ReceiverTerm, right : ReceiverTerm) -> Bool {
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
      (ArrayOf(a), ArrayOf(b)) => unify(a, b)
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
/// First occurrences bind parameters in declaration order. Later occurrences
/// constrain the receiver without adding method or associated type arguments.
fn TypeEnv::impl_pattern(
  self : TypeEnv,
  head : Form,
  annotation : Form,
  names : Array[String],
) -> (String, ReceiverPattern, Array[ValueType])? raise CompileError {
  let (family, written) = match annotation {
    Symbol(name) if name == "array/T" || self.templates.contains(name) =>
      (name, None)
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
    if arg is List([Symbol("array/T"), inner]) {
      return ArrayOf(parse(inner))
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
          "receiver parameters must be direct or nested under array/T",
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
      "expected receiver parameter '\{names[next]}' in the receiver",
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
  if name == "array/T" {
    self.array_type(slots[0])
  } else {
    self.instantiate_nominal(name, self.templates[name], slots)
  }
}
