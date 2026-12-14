// Resolve file-local nominal names while declarations still have a source owner.
// Only type positions are rewritten.
// Labels, value names and patterns have separate namespaces, and generic parameters shadow bare type names.

///|
priv struct NominalScope {
  query : TypeProbe?
  parameter_header : Form
  documents : Array[SourceDocument]?
  aliases : Map[String, String]
  operators : Set[String]
  owner_prefix : String
  unbound : Set[(String, String)]
  imports : Map[String, String]
  traits : Map[String, String]
  source_forms : Array[(Form, Form)]
  signature_types : Array[SignatureTypeUse]
  projections : Array[ProjectionUse]
  function_head : Form?
  enclosing_trait : String?
  in_signature : Bool
  params : Set[String]
}

///|
// Private traits and private receivers can bind file-local associated types.
fn Form::includes_private_name(self : Form) -> Bool {
  match self {
    Symbol(name) => name.has_prefix("{")
    List(parts) => parts.any(part => part.includes_private_name())
    _ => false
  }
}

///|
fn NominalScope::with_header(self : NominalScope, head : Form) -> NominalScope {
  let params : Set[String] = Set([])
  if head is List([_, .. vars]) {
    for param in vars {
      match param {
        Symbol(name) | List([Symbol(name), ..]) => params.insert(name)
        _ => ()
      }
    }
  }
  { ..self, params, parameter_header: head, }
}

///|
fn NominalScope::import_name(
  self : NominalScope,
  form : Form,
  kind~ : String = "function",
  track_unbound~ : Bool = true,
) -> Form {
  guard form is Symbol(name) && name.contains("/") else { return form }
  let label = name.split("/").next().unwrap_or("").to_owned()
  let suffix = name[label.length() + 1:]
  let resolved = match self.imports.get(label) {
    Some(prefix) => {
      let target = prefix + "/" + suffix.to_owned()
      if !suffix.contains("/") {
        return Symbol(target)
      }
      target
    }
    None => name
  }
  let in_owner = self.owner_prefix != "/" &&
    resolved.has_prefix(self.owner_prefix) &&
    !resolved[self.owner_prefix.length():].contains("/")
  if track_unbound && !in_owner {
    self.unbound.insert((kind, resolved))
  }
  Symbol(resolved)
}

///|
fn NominalScope::resource_name(
  self : NominalScope,
  form : Form,
  kind : String,
) -> Form {
  match form {
    Symbol(name) if self.owner_prefix != "/" && !name.contains("/") =>
      Symbol(self.owner_prefix + name)
    _ => self.import_name(form, kind~)
  }
}

///|
fn NominalScope::trait_name(
  self : NominalScope,
  form : Form,
  public_api~ : Bool = false,
) -> Form raise CompileError {
  let resolved = match form {
    Symbol(name) if self.traits.get(name) is Some(key) =>
      if public_api && key.has_prefix("{") {
        raise PrivateTraitInInterface(name)
      } else {
        Symbol(key)
      }
    Symbol(name) if self.owner_prefix != "/" && !name.contains("/") =>
      raise unknown_trait_at_token(self.documents, form, name)
    _ => self.import_name(form, kind="trait")
  }
  if self.query is Some(query) && resolved is Symbol(key) {
    query.observe_trait(form, key)
  }
  resolved
}

///|
fn NominalScope::function_header(
  self : NominalScope,
  head : Form,
  public_api : Bool,
) -> Form raise CompileError {
  guard head is List([name, .. params]) else { return head }
  let header = [name]
  for param in params {
    match param {
      List([id, .. bounds]) => {
        let entry = [id]
        for bound in bounds {
          if bound is List([owner, .. members]) {
            let resolved = [self.trait_name(owner, public_api~)]
            // A bound may project from the already resolved parameter prefix.
            let signature = {
              ..self,
              in_signature: true,
              function_head: Some(List(header.copy())),
            }
            for item in members {
              guard item is List([name, ty]) else { raise InvalidParameter }
              resolved.push(List([name, signature.annotation(ty, public_api)]))
            }
            entry.push(List(resolved))
          } else {
            entry.push(self.trait_name(bound, public_api~))
          }
        }
        header.push(List(entry))
      }
      _ => header.push(param)
    }
  }
  List(header)
}

///|
fn builtin_type_name(name : String) -> Bool {
  [
    "i32/T", "i64/T", "f32/T", "f64/T", "v128/T", "bool/T", "text/T", "byte-array/T",
    "funcref", "non-null-funcref", "i31/T", "extern/T", "eq/T", "arrayref", "structref",
    "exception", "unit/T", "->", "FnRef", "cont/T", "array/T", "Nullable",
  ].contains(name)
}

///|
fn NominalScope::external_type(
  self : NominalScope,
  name : String,
) -> Form raise CompileError {
  if self.owner_prefix != "/" && !name.contains("/") && !builtin_type_name(name) {
    raise UnknownType(name)
  }
  self.import_name(Symbol(name), kind="type")
}

///|
fn NominalScope::annotation_name(
  self : NominalScope,
  name : String,
  token : Form,
  arguments : Int32?,
  public_api : Bool,
  allow_holes~ : Bool = false,
) -> Form raise CompileError {
  let resolved = match self.aliases.get(name) {
    Some(key) => {
      if public_api && key.has_prefix("{") {
        raise PrivateTypeInInterface(name)
      }
      Symbol(key)
    }
    None =>
      self.external_type(name) catch {
        UnknownType(missing) =>
          raise unknown_type_at_token(self.documents, token, missing)
        err => raise err
      }
  }
  self.observe_annotation(token, resolved)
  if self.in_signature && resolved is Symbol(key) && !builtin_type_name(key) {
    self.signature_types.push({ resolved, token, arguments, })
  }
  if allow_holes && self.documents is Some(_) {
    if resolved == token {
      return token
    }
    self.source_forms.push((resolved, token))
  }
  resolved
}

///|
fn NominalScope::annotation(
  self : NominalScope,
  form : Form,
  public_api : Bool,
  allow_holes~ : Bool = false,
) -> Form raise CompileError {
  match form {
    List([Symbol("type/of") as head, .. parts]) => {
      guard parts is [Symbol(_) as owner, Symbol(_) as item, receiver] else {
        raise associated_type_error(
          self.documents,
          head,
          "expected (type/of Trait Member Receiver)",
        )
      }
      guard self.function_head is Some(signature) else {
        raise associated_type_error(
          self.documents,
          head,
          "type/of requires a function, method or test scope",
        )
      }
      let trait_name = self.trait_name(owner, public_api~)
      let resolved = self.annotation(receiver, public_api)
      self.projections.push({
        head,
        signature,
        enclosing_trait: self.enclosing_trait,
        owner,
        trait_name,
        item,
        receiver: resolved,
      })
      List([head, trait_name, item, resolved])
    }
    Symbol(name) if self.params.contains(name) => {
      self.observe_parameter(form, name)
      form
    }
    Symbol(name) =>
      self.annotation_name(name, form, None, public_api, allow_holes~)
    List([Symbol(name) as token, .. args]) => {
      let parts = [
        self.annotation_name(
          name,
          token,
          Some(args.length()),
          public_api,
          allow_holes~,
        ),
      ]
      for i, arg in args {
        parts.push(
          if arg.native_results_slot(name, i, args.length()) is Some(results) {
            List(
              [
                Symbol("list"),
                ..results.map(ty => {
                  self.annotation(ty, public_api, allow_holes~)
                }),
              ],
            )
          } else if allow_holes && arg is Symbol("_") {
            arg
          } else {
            self.annotation(arg, public_api, allow_holes~)
          },
        )
      }
      List(parts)
    }
    _ => form
  }
}

///|
fn NominalScope::type_list(
  self : NominalScope,
  form : Form,
  public_api~ : Bool = false,
) -> Form raise CompileError {
  guard form is List([Symbol("list") as head, .. params]) else { return form }
  let items = [head]
  for param in params {
    items.push(self.annotation(param, public_api))
  }
  List(items)
}

///|
fn NominalScope::fields(
  self : NominalScope,
  form : Form,
  public_api : Bool,
  lambda~ : Bool = false,
) -> Form raise CompileError {
  guard form is List([Symbol("list"), .. fields]) else { return form }
  let out = [Symbol("list")]
  for field in fields {
    out.push(
      match field {
        _ if lambda && field.is_binding_pattern() => field
        List([binder, ty]) if lambda => List([binder, self.expression_type(ty)])
        List(
          [
            Symbol("mut") as tag,
            binder,
            ty,
            Keyword("packed") as marker,
            .. rest,
          ],
        ) if !self.in_signature && !lambda =>
          List([tag, binder, self.annotation(ty, public_api), marker, ..rest])
        List([binder, ty, Keyword("packed") as marker, .. rest]) if !self.in_signature &&
          !lambda =>
          List([binder, self.annotation(ty, public_api), marker, ..rest])
        List([Symbol("mut") as tag, binder, ty, Keyword("optional") as marker]) if !self.in_signature &&
          !lambda =>
          List([tag, binder, self.annotation(ty, public_api), marker])
        List([binder, ty, Keyword("optional") as marker]) if !lambda =>
          List([binder, self.annotation(ty, public_api), marker])
        List(
          [
            Symbol("mut") as tag,
            binder,
            ty,
            Keyword("default") as marker,
            value,
          ],
        ) if !self.in_signature && !lambda =>
          List([tag, binder, self.annotation(ty, public_api), marker, value])
        List([binder, ty, Keyword("default") as marker, value]) if !lambda =>
          List([binder, self.annotation(ty, public_api), marker, value])
        List([.. labels, ty]) => {
          let parts = labels.to_owned()
          parts.push(self.annotation(ty, public_api))
          List(parts)
        }
        _ => field
      },
    )
  }
  List(out)
}

///|
fn NominalScope::arm_pattern(
  self : NominalScope,
  pattern : Form,
) -> Form raise CompileError {
  let root = [pattern]
  let pending = [(root, 0)]
  while pending.pop() is Some((parent, index)) {
    match parent[index] {
      List([Keyword("is") as head, annotation, child]) => {
        let children = [head, self.annotation(annotation, false), child]
        parent[index] = List(children)
        pending.push((children, 2))
      }
      List(parts) => {
        let children = parts.copy()
        let rewritten = List(children)
        if self.documents is Some(_) && parent[index].is_binding_pattern() {
          self.source_forms.push((rewritten, parent[index]))
        }
        parent[index] = rewritten
        for i, child in children {
          if child is List(_) {
            pending.push((children, i))
          }
        }
      }
      _ => ()
    }
  }
  root[0]
}

///|
fn NominalScope::expression_type(
  self : NominalScope,
  form : Form,
) -> Form raise CompileError {
  if form is Symbol("_") {
    return form
  }
  self.annotation(form, false, allow_holes=form.first_type_hole() is Some(_))
}

///|
fn NominalScope::expression(
  self : NominalScope,
  form : Form,
  constant~ : Bool = false,
) -> Form raise CompileError {
  // Each entry identifies a child in a fresh output list.
  // The input tree may belong to another compilation, so never rewrite its arrays in place.
  let root = [form]
  let pending = [(root, 0)]
  while pending.pop() is Some((parent, index)) {
    guard parent[index] is List(parts) && parts[:] is [head, .. args] else {
      continue
    }
    if head is Symbol("let/*") {
      parent[index] = expand_let_sequence(head, args, self.documents)
      pending.push((parent, index))
      continue
    }
    let out = parts.copy()
    let rewritten = List(out)
    if head is Keyword("fields") && self.documents is Some(_) {
      self.source_forms.push((rewritten, parent[index]))
    }
    parent[index] = rewritten
    // Preserve the written callee for lexical lookup during type checking.
    let head = self.import_name(head, track_unbound=false)
    if constant && head is Symbol(name) {
      out[0] = if self.operators.contains(name) {
        Symbol(self.owner_prefix + name)
      } else {
        head
      }
    }
    match (head, args) {
      (Symbol("new"), [List([Keyword("fields"), ..])]) => pending.push((out, 1))
      (Symbol("block"), [_, annotation, _]) => {
        out[2] = self.annotation(annotation, false)
        pending.push((out, 3))
      }
      (Symbol("as"), [annotation, _]) => {
        out[1] = if constant {
          self.annotation(annotation, false)
        } else {
          self.expression_type(annotation)
        }
        pending.push((out, 2))
      }
      (Symbol("let"), [binder, _, _]) => {
        if binder.annotated_pattern() is Some((pattern, annotation)) {
          // Keep the original pattern and hole tokens.
          // The ordinary ascription path resolves the type and checks the initializer exactly once.
          out[1] = pattern
          out[2] = List([Symbol("as"), annotation, out[2]])
        } else if binder is List([Symbol(_) as token, annotation]) &&
          !binder.is_binding_pattern() {
          out[1] = List([token, self.expression_type(annotation)])
        }
        pending.push((out, 3))
        pending.push((out, 2))
      }
      (
        Symbol(
          "cont/switch"
          | "cont/resume"
          | "cont/resume-throw"
          | "cont/resume-throw-ref" as op,
        ),
        _,
      ) =>
        for i = args.length() - 1; i >= 0; i = i - 1 {
          if (op == "cont/resume-throw" || op == "cont/switch") && i == 1 {
            out[i + 1] = self.resource_name(args[i], "tag")
          } else if args[i]
            is List([Keyword("on") as marker, tag, Keyword("switch") as action]) {
            out[i + 1] = List([marker, self.resource_name(tag, "tag"), action])
          } else if args[i]
            is List([Keyword("on") as marker, tag, bindings, body]) {
            let arm = [marker, self.resource_name(tag, "tag"), bindings, body]
            out[i + 1] = List(arm)
            pending.push((arm, 3))
          } else {
            pending.push((out, i + 1))
          }
        }
      (Symbol("try"), [_, .. arms]) => {
        for i, clause in arms {
          if clause
            is List(
              [Symbol("catch" | "catch/ref") as head, tag, bindings, body],
            ) {
            let arm = [head, self.resource_name(tag, "tag"), bindings, body]
            out[i + 2] = List(arm)
            pending.push((arm, 3))
          } else if clause
            is List([Symbol("catch/all") as head, first, .. rest]) {
            let arm = [head, first, ..rest]
            out[i + 2] = List(arm)
            pending.push((arm, arm.length() - 1))
          }
        }
        pending.push((out, 1))
      }
      (Symbol("match"), [_, .. arms]) => {
        for i = arms.length() - 1; i >= 0; i = i - 1 {
          if arms[i] is List([pattern, body]) {
            let arm = [self.arm_pattern(pattern), body]
            out[i + 2] = List(arm)
            pending.push((arm, 1))
          } else if arms[i]
            is List([pattern, Keyword("when") as marker, condition, body]) {
            let arm = [self.arm_pattern(pattern), marker, condition, body]
            out[i + 2] = List(arm)
            pending.push((arm, 3))
            pending.push((arm, 2))
          }
        }
        pending.push((out, 1))
      }
      (Symbol("lambda"), [params, _]) => {
        let signature = { ..self, in_signature: true, }
        out[1] = signature.fields(params, false, lambda=true)
        pending.push((out, 2))
      }
      (Symbol("lambda"), [params, result, _]) => {
        let signature = { ..self, in_signature: true, }
        out[1] = signature.fields(params, false, lambda=true)
        out[2] = signature.expression_type(result)
        pending.push((out, 3))
      }
      _ => {
        if head is List([callee, .. types]) {
          // The checker resolves the original callee in the calling module.
          let call = [callee]
          for ty in types {
            call.push(
              if ty is Symbol("_") {
                ty
              } else {
                self.annotation(ty, false, allow_holes=true)
              },
            )
          }
          out[0] = List(call)
        }
        if head
          is Symbol(
            "table/size"
            | "table/get"
            | "table/set"
            | "table/grow"
            | "table/fill"
            | "table/call"
            | "table/call-values"
            | "table/copy"
            | "table/init",
          ) &&
          !args.is_empty() {
          out[1] = self.resource_name(args[0], "table")
          if head is Symbol("table/copy") && args.length() >= 2 {
            out[2] = self.resource_name(args[1], "table")
          }
        }
        if head is Symbol(op) &&
          memory_instruction(op) is Some(_) &&
          !args.is_empty() {
          out[1] = self.resource_name(
            args[0],
            if op == "data/drop" {
              "data"
            } else {
              "memory"
            },
          )
          if (op == "memory/init" || op == "memory/copy") && args.length() >= 2 {
            out[2] = self.resource_name(
              args[1],
              if op == "memory/init" {
                "data"
              } else {
                "memory"
              },
            )
          }
        }
        if head
          is Symbol(
            "byte-array/from-data"
            | "byte-array/init-data"
            | "array/init-data",
          ) &&
          !args.is_empty() {
          out[1] = self.resource_name(args[0], "data")
        }
        if head is Symbol("array/from-data") && args.length() >= 2 {
          out[2] = self.resource_name(args[1], "data")
        }
        let explicit_elements = head is Symbol("array/from-elements") &&
          args.length() == 4
        if explicit_elements {
          out[2] = self.resource_name(args[1], "elements")
        } else if head
          is Symbol(
            "elements/drop"
            | "array/from-elements"
            | "array/init-elements",
          ) &&
          !args.is_empty() {
          out[1] = self.resource_name(args[0], "elements")
        }
        if head is Symbol("table/init") && args.length() >= 2 {
          out[2] = self.resource_name(args[1], "elements")
        }
        if head is Symbol("global/get" | "global/set") && !args.is_empty() {
          out[1] = self.resource_name(args[0], "global")
        }
        if head is Symbol("throw" | "cont/suspend") && !args.is_empty() {
          out[1] = self.resource_name(args[0], "tag")
        }
        // Keep expression targets attached to their source token.
        // Constants have no function scope and must resolve imports here.
        if constant &&
          head is Symbol("ref/func" | "ref/values") &&
          args.length() == 1 {
          out[1] = self.import_name(args[0])
        }
        if head is Symbol("table/call" | "table/call-values") &&
          args.length() >= 4 {
          out[3] = self.type_list(args[2])
          out[4] = self.annotation(args[3], false)
        }
        if head is Symbol("method" | "method/static") && !args.is_empty() {
          out[1] = self.trait_name(args[0]) catch {
            error => raise trait_lookup_error(self.documents, head, error)
          }
        }
        let first_expr = if head is Symbol("method/static") &&
          args.length() >= 3 {
          out[3] = self.annotation(args[2], false)
          4
        } else if explicit_elements ||
          (
            !args.is_empty() &&
            head
            is Symbol(
              "new"
              | "variant"
              | "variant/fn"
              | "ref/null"
              | "ref/cast"
              | "ref/test"
              | "array/literal"
              | "array/new-default"
              | "array/from-data",
            )
          ) {
          out[1] = if head is Symbol("array/literal") ||
            (head is Symbol("variant" | "variant/fn") && args[0] is Symbol("_")) {
            self.expression_type(args[0])
          } else if head is Symbol("new") && args[0] is Symbol(name) {
            let resolved = if self.aliases.get(name) is Some(key) {
              Symbol(key)
            } else {
              self.external_type(name)
            }
            self.observe_annotation(args[0], resolved)
            resolved
          } else {
            self.annotation(
              args[0],
              false,
              allow_holes=head is Symbol("new" | "variant" | "variant/fn"),
            )
          }
          2
        } else {
          1
        }
        for i = out.length() - 1; i >= first_expr; i = i - 1 {
          if out[i] is List(_) &&
            !((i == 3 || i == 4) &&
            head is Symbol("table/call" | "table/call-values")) {
            pending.push((out, i))
          }
        }
      }
    }
  }
  root[0]
}

///|
fn NominalScope::declaration(
  self : NominalScope,
  form : Form,
  exported : Set[String],
  privacy : PrivateFunctions,
) -> Form raise CompileError {
  match form {
    List([Symbol("test") as token, Text(_) as name, seed, body]) =>
      List([
        token,
        name,
        seed,
        { ..self, function_head: Some(token), }.expression(body),
      ])
    List([Symbol("test") as token, Text(_) as name, body]) =>
      List([
        token,
        name,
        { ..self, function_head: Some(token), }.expression(body),
      ])
    List(
      [
        Symbol("type/alias" | "type/alias/private" as tag),
        List([Symbol(name), .. params]) as head,
        target,
      ],
    ) =>
      List([
        Symbol("type/alias"),
        List([Symbol(self.aliases[name]), ..params]),
        self.with_header(head).annotation(target, tag == "type/alias"),
      ])
    List(
      [Symbol("type/alias" | "type/alias/private" as tag), Symbol(name), target],
    ) =>
      List([
        Symbol("type/alias"),
        Symbol(self.aliases[name]),
        self.annotation(target, tag == "type/alias"),
      ])
    List(
      [
        Symbol("struct/private" | "struct/opaque" | "struct" as tag),
        head,
        fields,
      ],
    ) => {
      let name = match head {
        Symbol(name) | List([Symbol(name), _, ..]) => name
        _ => raise InvalidRecord
      }
      let header = match self.aliases.get(name) {
        Some(key) => {
          guard tag == "struct/private" || !key.has_prefix("{") else {
            raise DuplicateName(name)
          }
          match head {
            List([_, .. vars]) => List([Symbol(key), ..vars])
            _ => Symbol(key)
          }
        }
        None => head
      }
      let kind = if tag == "struct/opaque" { tag } else { "struct" }
      List([
        Symbol(kind),
        header,
        self.with_header(head).fields(fields, tag == "struct"),
      ])
    }
    List(
      [Symbol("fn" | "fn/private" as tag) as keyword, head, args, result, body],
    ) => {
      let scope = self.with_header(head)
      let visible = match head {
        Symbol(name) | List([Symbol(name), ..]) =>
          tag == "fn" || exported.contains(name)
        _ => false
      }
      let header = scope.function_header(head, visible)
      let scope = { ..scope, function_head: Some(header), }
      let signature = { ..scope, in_signature: true, }
      List([
        keyword,
        header,
        signature.fields(args, visible),
        if result.first_type_hole() is Some(hole) {
          if visible {
            raise unknown_type_at_token(self.documents, hole, "_")
          }
          signature.expression_type(result)
        } else {
          signature.annotation(result, visible)
        },
        scope.expression(body),
      ])
    }
    List(
      [Symbol("enum" | "enum/opaque" | "enum/private" as tag), head, .. cases],
    ) => {
      let scope = self.with_header(head)
      let public_api = tag == "enum"
      let header = match head {
        Symbol(name) | List([Symbol(name), ..]) if self.aliases.contains(name) => {
          if tag != "enum/private" && self.aliases[name].has_prefix("{") {
            raise DuplicateName(name)
          }
          let key = Symbol(self.aliases[name])
          match head {
            List([_, .. params]) => {
              let parts = [key]
              parts.append(params)
              List(parts)
            }
            _ => key
          }
        }
        _ => head
      }
      let kind = if tag == "enum/opaque" { tag } else { "enum" }
      let out = [Symbol(kind), header]
      for arm in cases {
        if arm is List([label, .. types]) {
          let parts = [label]
          for ty in types {
            parts.push(scope.annotation(ty, public_api))
          }
          out.push(List(parts))
        } else {
          out.push(arm)
        }
      }
      List(out)
    }
    List([Symbol("trait" | "trait/private" as tag), name, .. entries]) => {
      let public_api = tag == "trait"
      let out = [Symbol("trait"), self.trait_name(name)]
      guard out[1] is Symbol(owner) else { raise InvalidTrait }
      let scope = {
        ..self,
        params: Set::from_array(["Self"]),
        in_signature: true,
        enclosing_trait: Some(owner),
      }
      let (parents, methods) = trait_header(entries)
      if !parents.is_empty() {
        out.push(Keyword("extends"))
        for i in 0..<parents.length() {
          out.push(self.trait_name(entries[i + 1], public_api~))
        }
      }
      for item in associated_names(methods, self.documents) {
        scope.params.insert(item)
      }
      if !parents.is_empty() && !methods.is_empty() {
        privacy.child_scopes[owner] = (scope, public_api)
      }
      for entry in methods {
        let entry_form = match entry {
          List([.. prefix, Keyword("default") as marker, target]) =>
            List([..prefix, marker, self.method_target(marker, target)])
          _ => entry
        }
        out.push(
          if parents.is_empty() {
            scope.method_signature(entry_form, public_api)
          } else {
            entry_form
          },
        )
      }
      List(out)
    }
    List([Symbol("impl") as head, owner, ty, .. methods]) => {
      let owner = self.trait_name(owner) catch {
        error => raise trait_lookup_error(self.documents, head, error)
      }
      let (params, entries) = impl_params(methods, self.documents)
      let scope = {
        ..self,
        params: Set::from_array(params),
        parameter_header: if params.is_empty() {
          Null
        } else {
          methods[1]
        },
        in_signature: true,
      }
      let receiver = scope.annotation(ty, false)
      let out = [head, owner, receiver]
      if !params.is_empty() {
        out.append(methods[:2])
      }
      for entry in entries {
        match entry {
          List([Symbol("type") as marker, name, value]) => {
            let public_api = !owner.includes_private_name() &&
              !receiver.includes_private_name()
            out.push(List([marker, name, scope.annotation(value, public_api)]))
          }
          List([label, target]) =>
            out.push(List([label, self.method_target(label, target)]))
          _ => out.push(entry)
        }
      }
      List(out)
    }
    List(
      [
        Symbol("memory" | "import/memory" | "passive-data" as tag),
        head,
        .. rest,
      ],
    ) => {
      let name = if self.owner_prefix == "/" {
        head
      } else {
        self.resource_name(
          head,
          if tag == "passive-data" {
            "data"
          } else {
            "memory"
          },
        )
      }
      let declaration = [Symbol(tag), name, ..rest]
      let width_index = if tag == "import/memory" { 4 } else { 2 }
      if tag != "passive-data" &&
        declaration.length() > width_index &&
        declaration[width_index] is Symbol(width) &&
        width.contains("/") {
        declaration[width_index] = self.annotation(
          declaration[width_index],
          false,
        )
      }
      if tag != "passive-data" {
        for i in width_index..<declaration.length() {
          if declaration[i] is List(_) {
            declaration[i] = self.expression(declaration[i], constant=true)
          }
        }
      }
      List(declaration)
    }
    List([Symbol("data") as tag, name, mem, offset, bytes]) =>
      List([
        tag,
        self.resource_name(name, "data"),
        self.resource_name(mem, "memory"),
        self.expression(offset, constant=true),
        bytes,
      ])
    List([Symbol("data") as tag, mem, offset, bytes]) =>
      List([
        tag,
        self.resource_name(mem, "memory"),
        self.expression(offset, constant=true),
        bytes,
      ])
    List(
      [Symbol("export") as tag, label, List([Symbol("memory") as kind, name])],
    ) => List([tag, label, List([kind, self.resource_name(name, "memory")])])
    List([Symbol("table" | "import/table" as tag), head, .. rest]) => {
      let parts = [Symbol(tag), self.resource_name(head, "table"), ..rest]
      let position = if tag == "table" { 2 } else { 4 }
      if parts.length() > position {
        parts[position] = self.annotation(parts[position], true)
      }
      if tag == "table" && rest is [.., Keyword("init"), init] {
        parts[parts.length() - 1] = self.expression(init, constant=true)
      }
      List(parts)
    }
    List([Symbol("global" | "import/global" as tag), head, .. rest]) => {
      let name = if self.owner_prefix == "/" {
        head
      } else {
        match head {
          List([Symbol("mut") as mut_tag, name]) =>
            List([mut_tag, self.resource_name(name, "global")])
          _ => self.resource_name(head, "global")
        }
      }
      let parts = [Symbol(tag), name, ..rest]
      if tag == "import/global" && parts.length() == 5 {
        parts[4] = self.annotation(parts[4], true)
      }
      if tag == "global" && parts.length() == 4 {
        parts[2] = self.annotation(parts[2], true)
        parts[3] = self.expression(parts[3], constant=true)
      }
      List(parts)
    }
    List(
      [Symbol("export") as tag, label, List([Symbol("global") as kind, name])],
    ) => List([tag, label, List([kind, self.resource_name(name, "global")])])
    List(
      [Symbol("export") as tag, label, List([Symbol("table") as kind, name])],
    ) => List([tag, label, List([kind, self.resource_name(name, "table")])])
    List(
      [
        Symbol("tag" | "import/tag") as tag,
        name,
        .. prefix,
        List([Symbol("list"), ..]) as params,
        reply,
      ],
    ) =>
      List(
        [
          tag,
          self.resource_name(name, "tag"),
          ..prefix,
          self.type_list(params, public_api=true),
          match reply {
            List([Symbol("list"), ..]) => self.type_list(reply, public_api=true)
            _ => self.annotation(reply, true)
          },
        ],
      )
    List([Symbol("tag" | "import/tag") as tag, name, .. prefix, params]) =>
      List(
        [
          tag,
          self.resource_name(name, "tag"),
          ..prefix,
          self.type_list(params, public_api=true),
        ],
      )
    List([Symbol("export") as head, label, List([Symbol("tag") as kind, name])]) =>
      List([head, label, List([kind, self.resource_name(name, "tag")])])
    List([Symbol("start") as tag, target]) =>
      List([tag, self.import_name(target)])
    List(
      [Symbol("export" | "export/values") as tag, label, Symbol(_) as target],
    ) => List([tag, label, self.import_name(target)])
    List(
      [
        Symbol("elements" | "passive-elements") as tag,
        .. prefix,
        List([Symbol("list") as list, .. items]),
      ],
    ) => {
      let out = [tag, ..prefix]
      if tag is Symbol("elements") && out.length() == 3 {
        out[1] = self.resource_name(out[1], "table")
        out[2] = self.expression(out[2], constant=true)
      }
      if tag is Symbol("passive-elements") && out.length() >= 2 {
        out[1] = self.resource_name(out[1], "elements")
        if out.length() == 3 {
          out[2] = self.annotation(out[2], true)
        }
      }
      out.push(
        List(
          [
            list,
            ..items.map(item => {
              if item is List(_) {
                self.expression(item, constant=true)
              } else {
                self.import_name(item)
              }
            }),
          ],
        ),
      )
      List(out)
    }
    List(
      [
        Symbol("import/fn" | "import/values") as tag,
        name,
        owner,
        field,
        params,
        result,
      ],
    ) => {
      let signature = { ..self, in_signature: true, }
      List([
        tag,
        name,
        owner,
        field,
        signature.type_list(params, public_api=true),
        signature.annotation(result, true),
      ])
    }
    List([Symbol("import"), ..]) => form
    _ => self.expression(form)
  }
}

///|
fn scope_private_types(
  forms : Array[Form],
  owner : String,
  privacy : PrivateFunctions,
) -> Array[Form] raise CompileError {
  let aliases : Map[String, String] = Map([])
  let traits : Map[String, String] = Map([])
  let imports = import_bindings(forms)
  privacy.imports_by_owner[owner] = imports
  let prefix = package_prefix(owner) + "/"
  let operators : Set[String] = Set([])
  for form in forms {
    if owner != "" &&
      form
      is List(
        [
          Symbol("fn" | "fn/private" | "import/fn" | "import/values"),
          Symbol(name)
          | List([Symbol(name), ..]),
          ..,
        ],
      ) &&
      module_operator_symbol(name[:]) {
      operators.insert(name)
    }
    if owner != "" &&
      form
      is List(
        [
          Symbol(
            "memory"
            | "import/memory"
            | "passive-data"
            | "data"
            | "import/tag"
            | "tag"
            | "table"
            | "import/table"
            | "passive-elements" as tag,
          ),
          Symbol(name),
          ..,
        ],
      ) &&
      (tag != "data" || form is List([_, _, _, _, _])) {
      if name.contains("/") {
        raise InvalidName(name)
      }
      validate_function_name(name)
      if tag == "memory" || tag == "import/memory" {
        privacy.package_memories.insert(prefix + name)
      } else if tag == "tag" || tag == "import/tag" {
        privacy.package_tags.insert(prefix + name)
      } else if tag == "passive-data" || tag == "data" {
        privacy.package_data.insert(prefix + name)
      } else if tag == "passive-elements" {
        privacy.package_elements.insert(prefix + name)
      } else {
        privacy.package_tables.insert(prefix + name)
      }
    }
    if owner != "" &&
      form is List([Symbol("global" | "import/global"), head, ..]) &&
      head is (Symbol(name) | List([Symbol("mut"), Symbol(name)])) {
      if name.contains("/") {
        raise InvalidName(name)
      }
      validate_function_name(name)
      privacy.package_globals.insert(prefix + name)
    }
    if form is List([Symbol("trait" | "trait/private" as tag), .. parts]) {
      guard parts is [Symbol(name), ..] else { raise InvalidTrait }
      if name.contains("{") ||
        name.contains("}") ||
        ((owner != "" || tag == "trait/private") && name.contains("/")) {
        raise InvalidName(name)
      }
      if traits.contains(name) {
        raise DuplicateName(name)
      }
      let key = if tag == "trait/private" {
        let key = "{" + owner + "}" + name
        privacy.private_traits[key] = name
        key
      } else if owner == "" {
        name
      } else {
        prefix + name
      }
      if privacy.annotation_query is Some(query) {
        query.trait_declarations[key] = form
      }
      traits[name] = key
    }
    if form
      is List(
        [
          Symbol(
            "type/alias"
            | "type/alias/private"
            | "struct/private"
            | "enum/private"
            | "enum/opaque"
            | "struct"
            | "struct/opaque"
            | "enum" as tag,
          ),
          .. parts,
        ],
      ) {
      // Public root records and enums already use their written names.
      if owner == "" &&
        tag is ("struct" | "struct/opaque" | "enum" | "enum/opaque") {
        if privacy.annotation_query is Some(query) &&
          parts is [head, ..] &&
          head is (Symbol(name) | List([Symbol(name), ..])) {
          query.index_type(head, name)
        }
        continue
      }
      let name = match (tag, parts) {
        (
          "type/alias"
          | "type/alias/private",
          [Symbol(name) | List([Symbol(name), _, ..]), _],
        ) => name
        ("type/alias" | "type/alias/private", _) => raise InvalidTypeAlias
        (
          "struct/private"
          | "struct"
          | "struct/opaque",
          [
            Symbol(name)
            | List([Symbol(name), _, ..]),
            List([Symbol("list"), ..]),
          ],
        ) => name
        ("enum/private" | "enum/opaque" | "enum", [Symbol(name), ..])
        | (
          "enum/private"
          | "enum/opaque"
          | "enum",
          [List([Symbol(name), _, ..]), ..],
        ) => name
        ("enum/private" | "enum/opaque" | "enum", _) => raise InvalidEnum
        _ => raise InvalidRecord
      }
      if builtin_type_name(name) || aliases.contains(name) {
        raise DuplicateName(name)
      }
      let public_type = tag != "struct/private" &&
        tag != "enum/private" &&
        tag != "type/alias/private"
      if name.contains("}") ||
        ((public_type || tag == "type/alias/private") && name.contains("/")) {
        raise InvalidName(name)
      }
      if public_type {
        aliases[name] = if owner == "" { name } else { prefix + name }
      } else {
        let key = "{" + owner + "}" + name
        aliases[name] = key
        privacy.private_type_keys.insert(key)
      }
      if privacy.annotation_query is Some(query) {
        query.index_type(parts[0], aliases[name])
      }
      if owner != "" && tag != "type/alias" && tag != "type/alias/private" {
        guard valid_wasm_name(name) else { raise InvalidName(name) }
        privacy.nominal_identities[aliases[name]] = {
          owner,
          name,
          argument_bytes: [],
        }
      }
      if tag == "type/alias" || tag == "type/alias/private" {
        let display = if owner == "" { name } else { owner + "/" + name }
        privacy.alias_sources[aliases[name]] = (display, parts[1])
      }
    }
  }
  let unqualified = owner == "" &&
    aliases.is_empty() &&
    traits.is_empty() &&
    imports.is_empty()
  if unqualified && privacy.annotation_query is None {
    return forms
  }
  let scope = NominalScope::{
    query: privacy.annotation_query,
    parameter_header: Null,
    documents: privacy.documents,
    operators,
    aliases,
    traits,
    imports,
    owner_prefix: prefix,
    unbound: privacy.unbound,
    params: Set([]),
    source_forms: privacy.source_forms,
    signature_types: privacy.signature_types,
    projections: privacy.projections,
    function_head: None,
    enclosing_trait: None,
    in_signature: false,
  }
  let exported : Set[String] = Set([])
  for form in forms {
    if form is List([Symbol("export" | "export/values"), Text(_), Symbol(name)]) {
      exported.insert(name)
    }
  }
  if unqualified {
    // The ordinary checker consumes the original tree for standalone files.
    // Observe annotation positions without publishing rewrites or diagnostics.
    guard scope.query is Some(query) &&
      query.containing_form(forms) is Some(selected) else {
      return forms
    }
    let observer = {
      ..scope,
      source_forms: [],
      signature_types: [],
      projections: [],
      unbound: Set([]),
    }
    ignore(observer.declaration(selected, exported, privacy)) catch {
      _ => ()
    }
    return forms
  }
  forms.map(f => scope.declaration(f, exported, privacy))
}

///|
/// Diagnostic names use the imports of the module containing the offending token.
fn PrivateFunctions::local_type_name(
  self : PrivateFunctions,
  owner : String,
  display : String,
) -> String {
  let imports = self.imports_by_owner.get(owner)
  let out = StringBuilder()
  let mut at = 0
  let mut trait_position = false
  while at < display.length() {
    let start = at
    while at < display.length() &&
          display[at] != '(' &&
          display[at] != ')' &&
          display[at] != ' ' {
      at += 1
    }
    if start == at {
      out.write_string(display[at:at + 1].to_owned())
      at += 1
      continue
    }
    let token = display[start:at].to_owned()
    let spelling = if trait_position {
      self.local_trait_name(owner, token)
    } else {
      match self.nominal_identities.get(token) {
        None if owner == "" &&
          self.private_type_keys.contains(token) &&
          token.has_prefix("{}") => token[2:].to_owned()
        Some(id) if id.owner == owner => id.name
        Some(id) if imports is Some(bindings) &&
          !self.private_type_keys.contains(token) => {
          let prefix = package_prefix(id.owner)
          imported_spelling(bindings, prefix, id.name, token)
        }
        _ => token
      }
    }
    trait_position = token == "type/of"
    out.write_string(spelling)
  }
  out.to_string()
}

///|
fn imported_spelling(
  imports : Map[String, String],
  prefix : String,
  item_name : String,
  fallback : String,
) -> String {
  let default_label = prefix.split("/").last().unwrap_or("").to_owned()
  let mut label : String? = None
  for candidate, target in imports {
    if target == prefix {
      if candidate == default_label {
        return candidate + "/" + item_name
      }
      if label is None || candidate < label.unwrap() {
        label = Some(candidate)
      }
    }
  }
  match label {
    Some(name) => name + "/" + item_name
    None => fallback
  }
}

///|
fn PrivateFunctions::local_trait_name(
  self : PrivateFunctions,
  owner : String,
  key : String,
) -> String {
  if self.private_traits.get(key) is Some(name) {
    return name
  }
  guard key.contains("/") else { return key }
  let item_name = key.split("/").last().unwrap().to_owned()
  let prefix = key[:key.length() - item_name.length() - 1].to_owned()
  if owner != "" && prefix == package_prefix(owner) {
    return item_name
  }
  // An indirect standard trait has no local import alias.
  // Render it with the same namespace a direct import would introduce.
  let fallback = if key.has_prefix("std/") { key[4:].to_owned() } else { key }
  match self.imports_by_owner.get(owner) {
    Some(imports) => imported_spelling(imports, prefix, item_name, fallback)
    None => fallback
  }
}
