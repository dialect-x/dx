// Free terms for the constructor and match fragment used by std/list.
// Item and Items denote arbitrary well-typed values, including heap references.

///|
#derive(Eq)
priv enum ListLawTerm {
  Item
  Items
  TaggedValue(Form, String, Array[ListLawTerm])
}

///|
fn reduce_list_law(
  expr : Form,
  bindings : Map[String, ListLawTerm],
) -> ListLawTerm raise {
  match expr {
    Symbol(name) => {
      guard bindings.get(name) is Some(value) else {
        fail("unbound name " + name)
      }
      value
    }
    List([Symbol("variant"), owner, Symbol(tag), .. fields]) => {
      let values = []
      for field in fields {
        values.push(reduce_list_law(field, bindings))
      }
      TaggedValue(owner, tag, values)
    }
    List([Symbol("match"), subject, .. arms]) => {
      guard reduce_list_law(subject, bindings) is TaggedValue(_, tag, fields) else {
        fail("cannot inspect an arbitrary input")
      }
      for arm in arms {
        guard arm is List([pattern, body]) else {
          fail("unsupported match arm")
        }
        if pattern == Symbol("_") {
          return reduce_list_law(body, bindings)
        }
        guard pattern is List([Symbol(label), .. names]) else {
          fail("unsupported pattern")
        }
        if label == tag {
          guard fields.length() == names.length() else {
            fail("constructor arity")
          }
          let locals = bindings.copy()
          for i, binder in names {
            guard binder is Symbol(name) else {
              fail("unsupported field pattern")
            }
            if name != "_" {
              locals[name] = fields[i]
            }
          }
          return reduce_list_law(body, locals)
        }
      }
      fail("no matching arm")
    }
    _ => fail("unsupported expression in list law")
  }
}

///|
fn apply_list_law(
  forms : Array[Form],
  name : String,
  args : Array[ListLawTerm],
) -> ListLawTerm raise {
  for form in forms {
    if form
      is List(
        [
          Symbol("fn"),
          List([Symbol(target), Symbol(_)]),
          List([Symbol("list"), .. params]),
          _,
          body,
        ],
      ) &&
      target == name {
      guard params.length() == args.length() else { fail("function arity") }
      let bindings = Map([])
      for i, param in params {
        guard param is List([Symbol(param_name), _]) else {
          fail("unsupported parameter")
        }
        bindings[param_name] = args[i]
      }
      return reduce_list_law(body, bindings)
    }
  }
  fail("missing list function " + name)
}

///|
test "list head and tail of prepend reduce for arbitrary inputs" {
  let forms = read(list_source)
  let link = apply_list_law(forms, "prepend", [Item, Items])
  let some = TaggedValue(read("(option/T Item)")[0], "Some", [Item])
  assert_true(apply_list_law(forms, "head", [link]) == some)
  assert_true(apply_list_law(forms, "tail", [link]) == Items)
}
