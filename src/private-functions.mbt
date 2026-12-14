///|
priv struct PrivateFunctions {
  annotation_query : TypeProbe?
  nominal_identities : Map[String, NominalIdentity]
  child_scopes : Map[String, (NominalScope, Bool)]
  inherited_items : Map[String, Array[(String, Form)]]
  inherited_objects : Array[InheritedObject]
  derive_sources : Map[String, Form]
  derivations : Array[(String, String, String)]
  documents : Array[SourceDocument]?
  mut has_std_option : Bool
  mut has_std_result : Bool
  mut has_std_pair : Bool
  opaque_owners : Map[String, String]
  imports_by_owner : Map[String, Map[String, String]]
  function_owners : Map[String, String]
  package_elements : Set[String]
  package_memories : Set[String]
  package_data : Set[String]
  package_tags : Set[String]
  package_tables : Set[String]
  package_globals : Set[String]
  unbound : Set[(String, String)]
  private_traits : Map[String, String]
  source_forms : Array[(Form, Form)]
  signature_types : Array[SignatureTypeUse]
  projections : Array[ProjectionUse]
  alias_sources : Map[String, (String, Form)]
  private_type_keys : Set[String]
  scopes : Map[String, Map[String, String]]
  original : Map[String, String]
}

///|
fn PrivateFunctions::source_form(self : PrivateFunctions, token : Form) -> Form {
  for (resolved, source) in self.source_forms {
    if physical_equal(resolved, token) {
      return source
    }
  }
  token
}

///|
fn declared_function_key(
  owner : String,
  name : String,
  private_decl~ : Bool,
) -> String {
  if private_decl {
    "[" + owner + "]" + name
  } else if owner == "" {
    name
  } else {
    package_prefix(owner) + "/" + name
  }
}

///|
fn source_function_key(
  aliases : Map[String, String],
  owner : String,
  name : String,
) -> String {
  match aliases.get(name) {
    Some(key) => key
    None if owner != "" && !name.contains("/") =>
      package_prefix(owner) + "/" + name
    None => name
  }
}

///|
fn PrivateFunctions::prepare_declarations(
  self : PrivateFunctions,
  forms : Array[Form],
  owner : String,
) -> Array[Form] raise CompileError {
  let forms = scope_private_types(forms, owner, self)
  let aliases : Map[String, String] = Map([])
  let mut rewrite_declarations = false
  for form in forms {
    if form is List([Symbol("test"), Text(name), ..]) {
      let key = test_key(name)
      self.original[key] = name
      self.function_owners[key] = owner
      self.scopes[key] = aliases
    }
    if form is List([Symbol("global"), ..]) {
      rewrite_declarations = true
    }
    if form is List([Symbol("struct/opaque"), .. parts]) {
      guard parts
        is [
          Symbol(name)
          | List([Symbol(name), _, ..]),
          List([Symbol("list"), ..]),
        ] else {
        raise InvalidRecord
      }
      rewrite_declarations = true
      self.opaque_owners[name] = owner
    }
    if form is List([Symbol("enum/opaque"), .. parts]) {
      guard parts is [Symbol(name) | List([Symbol(name), _, ..]), ..] else {
        raise InvalidEnum
      }
      rewrite_declarations = true
      self.opaque_owners[name] = owner
    }
    if form is List([Symbol("export" | "export/values"), _, Symbol(name)]) &&
      name.has_prefix("[") {
      raise InvalidExport
    }
    if form
      is List(
        [
          Symbol("table"),
          ..,
          Keyword("init"),
          List([Symbol("ref/func" | "ref/values"), Symbol(name)]),
        ],
      ) &&
      name.has_prefix("[") {
      raise InvalidTable
    }
    if form is List([Symbol("start"), Symbol(name)]) && name.has_prefix("[") {
      raise InvalidStart
    }
    if form
      is List(
        [
          Symbol("elements" | "passive-elements"),
          ..,
          List([Symbol("list"), .. items]),
        ],
      ) &&
      items.any(item => {
        match item {
          Symbol(name) | List([Symbol("ref/values"), Symbol(name)]) =>
            name.has_prefix("[")
          _ => false
        }
      }) {
      raise InvalidElements
    }
    if form is List([Symbol("trait"), _, .. entries]) &&
      entries.any(entry => {
        entry is List([.., Keyword("default"), Symbol(name)]) &&
        name.has_prefix("[")
      }) {
      raise InvalidTrait
    }
    // Callers of compile_wat may construct symbols directly without the reader.
    if form is List([Symbol("impl"), _, _, .. methods]) &&
      methods.any(entry => {
        entry is List([_, Symbol(name)]) && name.has_prefix("[")
      }) {
      raise InvalidImpl
    }
    if form
      is List(
        [
          Symbol("fn/private" | "fn" | "import/fn" | "import/values" as tag),
          .. parts,
        ],
      ) &&
      (tag == "fn/private" || owner != "") {
      let name = match (tag, parts) {
        ("import/fn" | "import/values", [Symbol(name), _, _, _, _]) => name
        ("import/fn" | "import/values", _) => raise InvalidImport
        (_, [Symbol(name) | List([Symbol(name), _, ..]), _, _, _]) => name
        _ => raise InvalidFunction
      }
      let key = declared_function_key(
        owner,
        name,
        private_decl=tag == "fn/private",
      )
      if tag == "fn/private" {
        if !(owner != "" && module_operator_symbol(name[:])) {
          validate_function_name(name)
        }
      } else {
        if name.contains("/") || name == "" {
          raise InvalidName(name)
        }
        validate_function_name(key, package_member=true)
      }
      if aliases.contains(name) {
        raise DuplicateName(name)
      }
      aliases[name] = key
      if tag == "fn/private" {
        self.original[key] = name
      }
    }
  }

  if owner == "" && aliases.is_empty() && !rewrite_declarations {
    return forms
  }
  forms.map(form => {
    match form {
      List(
        [Symbol("import/fn" | "import/values") as tag, Symbol(name), .. args],
      ) if aliases.get(name) is Some(key) => {
        if owner == "" {
          raise DuplicateName(name)
        }
        self.function_owners[key] = owner
        List([tag, Symbol(key), ..args])
      }
      List(
        [
          Symbol("elements" | "passive-elements" as kind),
          .. prefix,
          List([Symbol("list"), .. items]),
        ],
      ) => {
        let scoped = [Symbol("list")]
        for item in items {
          scoped.push(
            match item {
              List([Symbol("ref/values") as op, Symbol(name)]) =>
                List([op, Symbol(source_function_key(aliases, owner, name))])
              Symbol(name) => Symbol(source_function_key(aliases, owner, name))
              _ => item
            },
          )
        }
        let parts = [Symbol(kind)]
        parts.append(prefix)
        parts.push(List(scoped))
        List(parts)
      }
      List([Symbol("global") as tag, head, ty, initializer]) => {
        let mut value = initializer
        let wrappers : Array[Form?] = []
        while true {
          match value {
            List([Symbol("as"), annotation, inner]) => {
              wrappers.push(Some(annotation))
              value = inner
            }
            List([Symbol("ref/nullable"), inner]) => {
              wrappers.push(None)
              value = inner
            }
            _ => break
          }
        }
        if value
          is List([Symbol("ref/func" | "ref/values") as op, Symbol(name)]) {
          guard !name.has_prefix("[") else { raise InvalidGlobal }
          value = List([op, Symbol(source_function_key(aliases, owner, name))])
          while wrappers.pop() is Some(wrapper) {
            value = match wrapper {
              Some(annotation) => List([Symbol("as"), annotation, value])
              None => List([Symbol("ref/nullable"), value])
            }
          }
          List([tag, head, ty, value])
        } else {
          form
        }
      }
      List(
        [
          Symbol("table") as tag,
          .. limits,
          Keyword("init") as marker,
          List([Symbol("ref/func" | "ref/values") as op, Symbol(name)]),
        ],
      ) =>
        List(
          [
            tag,
            ..limits,
            marker,
            List([op, Symbol(source_function_key(aliases, owner, name))]),
          ],
        )
      List([Symbol("start"), Symbol(name)]) =>
        List([
          Symbol("start"),
          Symbol(source_function_key(aliases, owner, name)),
        ])
      List([Symbol("export" | "export/values" as kind), label, Symbol(name)]) =>
        List([
          Symbol(kind),
          label,
          Symbol(source_function_key(aliases, owner, name)),
        ])
      List([Symbol("enum/opaque"), .. parts]) => List([Symbol("enum"), ..parts])
      List([Symbol("struct/opaque"), name, fields]) =>
        List([Symbol("struct"), name, fields])
      List([Symbol("fn/private" | "fn" as tag) as keyword, head, .. rest]) => {
        let name = match head {
          Symbol(name) | List([Symbol(name), ..]) => name
          _ => ""
        }
        if owner == "" && tag == "fn" && aliases.contains(name) {
          raise DuplicateName(name)
        }
        let key = aliases.get(name).unwrap_or(name)
        self.function_owners[key] = owner
        self.scopes[key] = aliases
        let scoped_head = match head {
          List([_, .. vars]) => {
            let header = [Symbol(key)]
            header.append(vars)
            List(header)
          }
          _ => Symbol(key)
        }
        let parts = [keyword, scoped_head]
        parts.append(rest)
        List(parts)
      }
      List([Symbol("trait") as tag, name, .. entries]) => {
        let parts = [tag, name]
        for entry in entries {
          parts.push(
            match entry {
              List([.. prefix, Keyword("default") as marker, Symbol(target)]) =>
                List(
                  [
                    ..prefix,
                    marker,
                    Symbol(source_function_key(aliases, owner, target)),
                  ],
                )
              _ => entry
            },
          )
        }
        List(parts)
      }
      List([Symbol("impl") as head, trait_name, ty, .. methods]) => {
        let parts = [head, trait_name, ty]
        let methods = if methods
          is [Keyword("params") as marker, params, .. entries] {
          parts.push(marker)
          parts.push(params)
          entries
        } else {
          methods
        }
        for entry in methods {
          parts.push(
            match entry {
              List([label, Symbol(target)]) =>
                List([
                  label,
                  Symbol(source_function_key(aliases, owner, target)),
                ])
              _ => entry
            },
          )
        }
        List(parts)
      }
      _ => form
    }
  })
}
