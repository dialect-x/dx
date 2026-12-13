///|
/// Use to explain why an implementation fails a method requirement.
/// Identify the mismatched target, type bound or part of the signature.
#derive(Eq, Debug)
pub(all) enum MethodMismatch {
  UnknownTarget
  TypeParameterCount(Int32, Int32)
  UnsatisfiedBound(String)
  StrongerMethodBound(String, String)
  ParameterCount(Int32, Int32)
  ParameterType(Int32, String, String)
  ReturnType(String, String)
}

///|
/// Use to handle rejected programs before presenting diagnostics.
/// Match the error variant to recover details about the invalid source or its imports.
#derive(Eq, Debug)
pub(all) suberror CompileError {
  ExpectedOneExpression
  ExpectedI32
  InvalidLaneIndex
  ExpectedShuffleMask
  InvalidI64Literal
  InvalidV128Literal
  InvalidF32Literal
  ExpectedNumberLiteral
  ExpectedBinaryAdd
  UnknownExpression
  FunctionResultTypeAt(String, Int32, Int32, String, String)
  LambdaResultTypeAt(String, Int32, Int32, String, String)
  InitializerTypeAt(String, Int32, Int32, String, String, String)
  GuardTypeAt(String, Int32, Int32, String)
  MatchArmTypeAt(String, Int32, Int32, Int32, String, String)
  UnboundNameAt(String, Int32, Int32, String, String?)
  InvalidParameterDefault(String)
  ParameterDefaultAt(String, Int32, Int32, String)
  CallArityRangeAt(String, Int32, Int32, String, Int32, Int32, Int32)
  InvalidArgumentLabel(String)
  ArgumentLabelAt(String, Int32, Int32, String, String)
  LabeledArgumentTypeAt(String, Int32, Int32, String, String, String, String)
  ArgumentTypeAt(String, Int32, Int32, String, Int32, String, String)
  CallArityAt(
    String,
    Int32,
    Int32,
    String,
    Int32,
    Int32,
    type_arguments~ : Bool,
  )
  OutsideLoop(String)
  InvalidBlockLabel
  UnknownBlockLabel(String)
  InvalidLoopLabel
  UnknownLoopLabel(String)
  InvalidTest(String)
  InvalidTestAt(String, Int32, Int32, String)
  InvalidFunction
  InvalidExport
  InvalidStart
  InvalidModuleName
  DuplicateModuleName
  InvalidModuleExports
  InvalidCommandMain
  UnknownElements(String)
  InvalidElements
  UnknownElementTarget(String)
  GenericElementTarget(String)
  InvalidData
  UnknownData(String)
  InvalidCatch
  InvalidTag
  ExpectedExceptionTag(String)
  InvalidSwitchTag
  InvalidSwitchTarget
  InvalidResumeHandler
  UnknownTag(String)
  InvalidTableCall
  InvalidTable
  UnknownTable(String)
  InvalidMemory
  UnknownMemory(String)
  InvalidGlobal
  ImmutableGlobal(String)
  MutableGlobalInitializer(String)
  UnknownGlobal(String)
  DuplicateStart
  UnknownStartTarget(String)
  InvalidStartSignature(String)
  DuplicateExport(String)
  GenericExportTarget(String)
  UnknownExportTarget(String)
  ExpectedPair(String)
  ExpectedWasmResultPair(String)
  InvalidImport
  UnknownModule(String)
  MissingImport(String)
  InvalidModule(String)
  ModuleReadError(String, ReadError)
  SourceFileError(String, String)
  InvalidTrait
  MethodDispatch(String, String)
  MethodDispatchAt(String, Int32, Int32, String, String)
  InvalidAssociatedType(String)
  AssociatedTypeAt(String, Int32, Int32, String)
  InvalidTraitObject(String)
  InvalidTraitObjectAt(String, Int32, Int32, String)
  InvalidImpl
  ImplSignatureAt(String, Int32, Int32, String, String, String, MethodMismatch)
  UnknownTraitAt(String, Int32, Int32, String)
  UnknownMethodAt(String, Int32, Int32, String, String)
  AmbiguousMethodAt(String, Int32, Int32, String, String)
  UnknownTrait(String)
  CyclicTrait(String)
  AmbiguousMethod(String, String)
  UnknownMethod(String, String)
  MissingMethod(String, String)
  InvalidMethodDefault(String, String, String)
  DerivedFieldMissingImplAt(
    String,
    Int32,
    Int32,
    String,
    String,
    String,
    String,
    required_by~ : Array[(String, String)],
  )
  DerivedFieldMissingImpl(String, String, String, String)
  InvalidDerive(String)
  InvalidDeriveAt(String, Int32, Int32, String)
  UnsupportedDerive(String)
  UnsupportedDeriveAt(String, Int32, Int32, String)
  MutableDerivedHashField(String, String)
  MutableDerivedOrderField(String, String)
  MissingImpl(String, String)
  MissingImplAt(
    String,
    Int32,
    Int32,
    String,
    String,
    String,
    required_by~ : Array[(String, String)],
  )
  DuplicateImpl(String, String)
  ExpectedGCReference(String)
  InvalidCastTarget(String)
  ExpectedNullable(String)
  ExpectedArray(String)
  NonDefaultableElement(String)
  ExpectedNumericElement(String)
  PropagationErrorTypeAt(String, Int32, Int32, String, String, lambda~ : Bool)
  PropagationReturnAt(String, Int32, Int32, String, String, String)
  ExpectedOption(String)
  ExpectedOptionReturn(String)
  ExpectedResult(String)
  ExpectedResultReturn(String)
  ExpectedCallable(String)
  CannotInfer(String)
  LambdaArityAt(String, Int32, Int32, Int32, Int32)
  LambdaParameterTypeAt(String, Int32, Int32, Int32, String, String)
  CannotInferLambdaInputAt(String, Int32, Int32)
  CannotInferLambdaParameterAt(String, Int32, Int32, String)
  CannotInferLambdaResultAt(String, Int32, Int32)
  CannotInferFunctionResultAt(String, Int32, Int32, String)
  TypeArgumentMismatchAt(String, Int32, Int32, String, String, String)
  CannotInferArrayAt(String, Int32, Int32)
  ArrayLiteralContextAt(String, Int32, Int32, String)
  EnumContextAt(String, Int32, Int32, String?)
  ArrayElementTypeAt(String, Int32, Int32, Int32, String, String)
  CannotInferAnnotationAt(String, Int32, Int32, String?)
  CannotInferTypeArgumentAt(String, Int32, Int32, String, String)
  InvalidParameter
  InvalidRecord
  InvalidField(String)
  InvalidFieldAt(String, Int32, Int32, String)
  InvalidTypeAlias
  TypeAliasArityAt(String, Int32, Int32, String, Int32, Int32)
  CyclicTypeAlias(Array[String])
  CyclicTypeAliasAt(String, Int32, Int32, Array[String])
  ExpandingType(String)
  InvalidEnum
  InvalidPattern
  InvalidPatternAt(String, Int32, Int32, String)
  PatternShapeAt(String, Int32, Int32, String, String)
  PatternBindingType(String, String, String)
  PatternBindingTypeAt(String, Int32, Int32, String, String, String)
  MissingPatternBinding(String)
  MissingPatternBindingAt(String, Int32, Int32, String)
  ExtraPatternBindingAt(String, Int32, Int32, String)
  UnreachablePattern
  UnreachablePatternAt(String, Int32, Int32)
  ExpectedEnum(String)
  UnknownCase(String, String)
  UnknownCaseAt(String, Int32, Int32, String, String, String?)
  MissingCase(String, String)
  MissingCaseAt(String, Int32, Int32, String, String)
  ExpectedRecord(String)
  UnknownField(String, String)
  UnknownFieldAt(String, Int32, Int32, String, String, String?)
  FieldTypeAt(String, Int32, Int32, String, String, String, String)
  MissingField(String, String)
  MissingFieldAt(String, Int32, Int32, String, String)
  DuplicateFieldAt(String, Int32, Int32, String, String)
  ImmutableField(String, String)
  ImmutableFieldAt(String, Int32, Int32, String, String)
  InvalidName(String)
  DuplicateName(String)
  DuplicateBindingAt(String, Int32, Int32, String)
  DuplicatePatternFieldAt(String, Int32, Int32, String)
  UnknownType(String)
  UnknownTypeAt(String, Int32, Int32, String)
  PrivateTraitInInterface(String)
  PrivateTypeInInterface(String)
  OpaqueRecord(String)
  OpaqueEnum(String)
  WrongArity(String, Int32)
  TypeMismatch(String, String)
}

///|
#derive(Eq, Hash)
priv enum ValueType {
  // Preserve the final syntactic type for operand inference outside branch joins.
  Never(ValueType)
  Nullable(ValueType)
  I32
  I64
  F32
  F64
  BoolType
  TextType
  BytesType
  FuncRef
  NonNullFuncRef
  NativeRef(Int32, String)
  Continuation(Int32, String)
  I31Ref
  EqRef
  AbstractArrayRef
  AbstractStructRef
  ExceptionRef
  ExternRef
  V128
  UnitType
  // Native signature results and internal multi-result blocks.
  ResultVector(Array[ValueType])
  ArrayType(Int32, String)
  ClosureType(Int32, String)
  Rigid(String)
  Constrained(String, Array[(String, String, ValueType)])
  Projection(String, String, String)
  EnumType(Int32, String)
  Record(Int32, String)
}

///|
fn ValueType::name(self : ValueType) -> String {
  match self {
    Nullable(inner) => "(Nullable " + inner.name() + ")"
    ArrayType(_, name)
    | ClosureType(_, name)
    | Continuation(_, name)
    | NativeRef(_, name)
    | Rigid(name)
    | Constrained(name, _) => name
    Projection(owner, item, param) => "(type/of \{owner} \{item} \{param})"
    I64 => "i64/T"
    F32 => "f32/T"
    F64 => "f64/T"
    I32 => "i32/T"
    BoolType => "bool/T"
    NonNullFuncRef => "non-null-funcref"
    FuncRef => "funcref"
    V128 => "v128/T"
    ExceptionRef => "exception"
    ExternRef => "extern/T"
    AbstractArrayRef => "arrayref"
    AbstractStructRef => "structref"
    EqRef => "eq/T"
    I31Ref => "i31/T"
    BytesType => "byte-array/T"
    TextType => "text/T"
    Never(_) => "<never>"
    UnitType => "unit/T"
    ResultVector(types) => "[" + types.map(t => t.name()).join(" ") + "]"
    Record(_, name) | EnumType(_, name) => name
  }
}

///|
fn ValueType::wat(self : ValueType) -> String {
  match self {
    I64 => "i64"
    F32 => "f32"
    F64 => "f64"
    Never(_)
    | Rigid(_)
    | Constrained(_, _)
    | Projection(_, _, _)
    | I32
    | BoolType
    | UnitType => "i32"
    Nullable(inner) => "(ref null " + inner.heap_name().unwrap() + ")"
    NonNullFuncRef => "(ref func)"
    FuncRef => "funcref"
    V128 => "v128"
    ExceptionRef => "(ref exn)"
    _ => "(ref " + self.heap_name().unwrap() + ")"
  }
}

///|
priv struct Function {
  bindings : Map[String, ValueType]
  name : String
  params : Array[(Form, ValueType)]
  result : ValueType
  body : Form
}

///|
fn opcode(name : String) -> (String, ValueType, ValueType)? {
  match name {
    "i8x16/add-saturating" => Some(("i8x16.add_sat_s", V128, V128))
    "i8x16/add-saturating-unsigned" => Some(("i8x16.add_sat_u", V128, V128))
    "i8x16/sub-saturating" => Some(("i8x16.sub_sat_s", V128, V128))
    "i8x16/sub-saturating-unsigned" => Some(("i8x16.sub_sat_u", V128, V128))
    "i8x16/+" => Some(("i8x16.add", V128, V128))
    "i8x16/-" => Some(("i8x16.sub", V128, V128))
    "i16x8/add-saturating" => Some(("i16x8.add_sat_s", V128, V128))
    "i16x8/add-saturating-unsigned" => Some(("i16x8.add_sat_u", V128, V128))
    "i16x8/sub-saturating" => Some(("i16x8.sub_sat_s", V128, V128))
    "i16x8/sub-saturating-unsigned" => Some(("i16x8.sub_sat_u", V128, V128))
    "i16x8/+" => Some(("i16x8.add", V128, V128))
    "i16x8/-" => Some(("i16x8.sub", V128, V128))
    "i16x8/*" => Some(("i16x8.mul", V128, V128))
    "i32x4/+" => Some(("i32x4.add", V128, V128))
    "i32x4/-" => Some(("i32x4.sub", V128, V128))
    "i32x4/*" => Some(("i32x4.mul", V128, V128))
    "i64x2/+" => Some(("i64x2.add", V128, V128))
    "i64x2/-" => Some(("i64x2.sub", V128, V128))
    "i64x2/*" => Some(("i64x2.mul", V128, V128))
    "f32x4/+" => Some(("f32x4.add", V128, V128))
    "f32x4/-" => Some(("f32x4.sub", V128, V128))
    "f32x4/*" => Some(("f32x4.mul", V128, V128))
    "f32x4//" => Some(("f32x4.div", V128, V128))
    "f64x2/+" => Some(("f64x2.add", V128, V128))
    "f64x2/-" => Some(("f64x2.sub", V128, V128))
    "f64x2/*" => Some(("f64x2.mul", V128, V128))
    "f64x2//" => Some(("f64x2.div", V128, V128))
    "+" | "i32/+" => Some(("i32.add", I32, I32))
    "-" | "i32/-" => Some(("i32.sub", I32, I32))
    "*" | "i32/*" => Some(("i32.mul", I32, I32))
    "i32/div" | "i32//" => Some(("i32.div_s", I32, I32))
    "i32/rem" | "i32/%" => Some(("i32.rem_s", I32, I32))
    "i32/and" | "i32/&" => Some(("i32.and", I32, I32))
    "i32/or" | "i32/|" => Some(("i32.or", I32, I32))
    "i32/xor" | "i32/^" => Some(("i32.xor", I32, I32))
    "i32/shift-left" | "i32/<<" => Some(("i32.shl", I32, I32))
    "i32/shift-right" | "i32/>>" => Some(("i32.shr_s", I32, I32))
    "i32/shift-right-unsigned" | "i32/>>>" => Some(("i32.shr_u", I32, I32))
    "i32/rotate-left" => Some(("i32.rotl", I32, I32))
    "i32/rotate-right" => Some(("i32.rotr", I32, I32))
    "i32/div-unsigned" => Some(("i32.div_u", I32, I32))
    "i32/rem-unsigned" => Some(("i32.rem_u", I32, I32))
    "i64/div-unsigned" => Some(("i64.div_u", I64, I64))
    "i64/rem-unsigned" => Some(("i64.rem_u", I64, I64))
    "i64/add" | "i64/+" => Some(("i64.add", I64, I64))
    "i64/sub" | "i64/-" => Some(("i64.sub", I64, I64))
    "i64/mul" | "i64/*" => Some(("i64.mul", I64, I64))
    "i64/div" | "i64//" => Some(("i64.div_s", I64, I64))
    "i64/rem" | "i64/%" => Some(("i64.rem_s", I64, I64))
    "i64/and" | "i64/&" => Some(("i64.and", I64, I64))
    "i64/or" | "i64/|" => Some(("i64.or", I64, I64))
    "i64/xor" | "i64/^" => Some(("i64.xor", I64, I64))
    "i64/shift-left" | "i64/<<" => Some(("i64.shl", I64, I64))
    "i64/shift-right" | "i64/>>" => Some(("i64.shr_s", I64, I64))
    "i64/shift-right-unsigned" | "i64/>>>" => Some(("i64.shr_u", I64, I64))
    "i64/rotate-left" => Some(("i64.rotl", I64, I64))
    "i64/rotate-right" => Some(("i64.rotr", I64, I64))
    _ => binary_comparison(name)
  }
}

///|
fn module_operator_symbol(name : StringView) -> Bool {
  name is ("+" | "-" | "*" | "=" | "!=")
}

///|
fn validate_function_name(
  name : String,
  package_member~ : Bool = false,
) -> Unit raise CompileError {
  let spelling = if package_member {
    name.split("/").last().unwrap_or("")
  } else {
    name[:]
  }
  if !(package_member && module_operator_symbol(spelling)) {
    for c in spelling {
      guard c.is_ascii_alphabetic() ||
        c.is_ascii_digit() ||
        c == '_' ||
        c == '-' ||
        c == '/' else {
        raise InvalidName(name)
      }
    }
  }
  match name {
    "if"
    | "if/likely"
    | "if/unlikely"
    | "select"
    | "fn"
    | "fn/private"
    | "struct/opaque"
    | "type/alias"
    | "type/alias/private"
    | "struct/private"
    | "enum/opaque"
    | "enum/private"
    | "text/code-unit-length"
    | "f32/literal"
    | "f64/literal"
    | "i64/high-bits"
    | "i64/low-bits"
    | "i64/mul-wide"
    | "i64/mul-wide-unsigned"
    | "i64/add128"
    | "i64/sub128"
    | "i64/literal"
    | "v128/literal"
    | "i64/from-bits"
    | "f64/high-bits"
    | "f64/low-bits"
    | "f64/from-bits"
    | "text/slice"
    | "global/set"
    | "passive-data"
    | "data"
    | "memory"
    | "import/tag"
    | "tag"
    | "try"
    | "catch/ref"
    | "catch/all"
    | "catch"
    | "rethrow"
    | "throw"
    | "import/table"
    | "elements/drop"
    | "table/call-values"
    | "table/call"
    | "table/init"
    | "passive-elements"
    | "elements"
    | "table"
    | "table/fill"
    | "table/grow"
    | "table/copy"
    | "table/set"
    | "cont/suspend"
    | "cont/switch"
    | "cont/new"
    | "cont/bind"
    | "cont/resume"
    | "cont/resume-throw"
    | "cont/resume-throw-ref"
    | "ref/values"
    | "ref/func"
    | "ref/null"
    | "ref/nullable"
    | "ref/require-non-null"
    | "ref/cast"
    | "ref/test"
    | "eq/of-ref"
    | "ref/same"
    | "ref/null-func"
    | "table/get"
    | "ref/is-null"
    | "table/size"
    | "import/memory"
    | "global/get"
    | "text/from-code-units"
    | "text/code-unit-at"
    | "global"
    | "import/global"
    | "import/fn"
    | "import/values"
    | "start"
    | "module/exports"
    | "module/name"
    | "export"
    | "export/values"
    | "import"
    | "namespace"
    | "trait"
    | "trait/private"
    | "impl"
    | "method"
    | "method/static"
    | "enum"
    | "variant"
    | "variant/fn"
    | "return"
    | "raise"
    | "try/option"
    | "try/result"
    | "match"
    | "struct"
    | "new"
    | "get"
    | "with"
    | "set"
    | "do"
    | "or"
    | "and"
    | "bool/&&"
    | "bool/||"
    | "as"
    | "lambda"
    | "apply"
    | "trap"
    | "block"
    | "leave"
    | "break"
    | "continue"
    | "while"
    | "byte-array/literal"
    | "byte-array/from-data"
    | "byte-array/init-data"
    | "array/init-data"
    | "array/from-elements"
    | "array/init-elements"
    | "let/*"
    | "let"
    | "" => raise InvalidName(name)
    _ if memory_instruction(name) is Some(_) ||
      byte_instruction(name) is Some(_) ||
      array_arity(name) is Some(_) ||
      name is ("array/literal" | "array/new-default" | "array/from-data") =>
      raise InvalidName(name)
    _ if lane_instruction(name) is Some(_) || scalar_op(name) is Some(_) =>
      raise InvalidName(name)
    _ if opcode(name) is Some(_) => raise InvalidName(name)
    _ => ()
  }
}

///|
fn generic_header(
  head : Form,
) -> (String, Array[String], Map[String, Array[String]], Array[ItemEquality]) raise CompileError {
  let equalities = []
  let bounds : Map[String, Array[String]] = Map([])
  let type_params = []
  let name = match head {
    Symbol(name) => name
    List([Symbol(name), first, .. rest]) => {
      for param in [first, ..rest] {
        let id = match param {
          Symbol(id) => id
          List([Symbol(id), first, .. rest]) => {
            let constraints = []
            for form in [first, ..rest] {
              let bound = match form {
                Symbol(bound) => bound
                List([Symbol(owner), .. entries]) if !entries.is_empty() => {
                  for entry in entries {
                    guard entry is List([Symbol(item) as token, ty]) else {
                      raise InvalidParameter
                    }
                    equalities.push({ param: id, owner, item, token, ty, })
                  }
                  owner
                }
                _ => raise InvalidParameter
              }
              if constraints.contains(bound) {
                raise DuplicateName(bound)
              }
              constraints.push(bound)
            }
            bounds[id] = constraints
            id
          }
          _ => raise InvalidParameter
        }
        if type_params.contains(id) {
          raise DuplicateName(id)
        }
        type_params.push(id)
      }
      name
    }
    _ => raise InvalidFunction
  }
  (name, type_params, bounds, equalities)
}

///|
fn function_template(
  form : Form,
  privacy : PrivateFunctions,
  records : TypeEnv,
  documents : Array[SourceDocument]?,
) -> FunctionTemplate raise CompileError {
  if form is List([Symbol("test") as keyword, Text(label), .. args]) {
    let (params, body) = match args {
      [body] => ([], body)
      [List([Symbol("list"), Symbol(_) as binder]), body] =>
        ([(binder, Symbol("i32/T"))], body)
      _ => raise InvalidFunction
    }
    return {
      keyword,
      name: test_key(label),
      bounds: Map([]),
      equalities: [],
      type_params: [],
      params,
      forwarding: None,
      lambda_binding: None,
      defaults: [],
      result: Symbol("bool/T"),
      body,
    }
  }
  let private_decl = form is List([Symbol("fn/private"), ..])
  guard form
    is List(
      [
        Symbol("fn" | "fn/private") as keyword,
        head,
        List([Symbol("list"), .. args]),
        result,
        body,
      ],
    ) else {
    raise InvalidFunction
  }
  let (name, type_params, bounds, equalities) = generic_header(head)
  if private_decl {
    guard privacy.original.contains(name) else { raise InvalidFunction }
  } else {
    validate_function_name(
      name,
      package_member=privacy.function_owners.get(name).unwrap_or("") != "",
    )
  }
  let params = []
  let names : Set[String] = Set([])
  let defaults = []
  for arg in args {
    let (binder, annotation) = match arg {
      List([binder, ty]) => {
        if !defaults.is_empty() {
          raise parameter_error(
            documents, binder, "required parameter follows a default",
          )
        }
        (binder, ty)
      }
      List([Symbol(label) as binder, ty, Keyword("optional") as marker]) => {
        records.validate_annotation(ty, type_params)
        guard records.option_payload(ty, type_params) is Some(payload) else {
          raise parameter_error(
            documents,
            marker,
            "optional parameter '\{label}' expects (option/T Item)",
          )
        }
        defaults.push(ParameterDefault::Optional(payload))
        (binder, ty)
      }
      List([_, _, Keyword("optional") as marker, ..]) =>
        raise parameter_error(
          documents, marker, "expected (name (option/T Item) :optional)",
        )
      List([Symbol(label) as binder, ty, Keyword("default") as marker, value]) => {
        if value is List([Symbol("variant"), Symbol("_"), Symbol(case_name)]) {
          let tag = records.default_variant_tag(
            documents,
            privacy.function_owners.get(name).unwrap_or(""),
            type_params,
            label,
            ty,
            marker,
            case_name,
          )
          defaults.push(ParameterDefault::Variant(value, tag))
        } else {
          records.check_literal_default(
            documents, type_params, label, ty, marker, value,
          )
          defaults.push(ParameterDefault::Literal(value))
        }
        (binder, ty)
      }
      List([_, _, Keyword("default") as marker, ..]) =>
        raise parameter_error(
          documents, marker, "expected (name type :default literal)",
        )
      _ => raise InvalidParameter
    }
    check_parameter_binder(binder, names, documents)
    params.push((binder, annotation))
  }
  {
    keyword,
    name,
    bounds,
    equalities,
    type_params,
    params,
    forwarding: None,
    lambda_binding: None,
    defaults,
    result,
    body,
  }
}

///|
fn require_type(
  actual : ValueType,
  expected : ValueType,
) -> Unit raise CompileError {
  if actual != expected {
    raise TypeMismatch(expected.name(), actual.name())
  }
}

///|
priv struct ReturnContext {
  mut pending : Array[(ValueType) -> Unit raise CompileError]?
  mut propagated_error : ValueType?
  mut ty : ValueType?
}

///|
fn ReturnContext::observe(
  self : ReturnContext,
  actual : ValueType,
) -> Unit raise CompileError {
  if actual is Never(_) {
    return
  }
  match self.ty {
    Some(expected) => require_type(actual, expected)
    None => self.ty = Some(actual)
  }
}

///|
fn Scope::observe_result(
  self : Scope,
  actual : ValueType,
  location : (Form, Int32)?,
) -> Unit raise CompileError {
  self.returns.observe(actual) catch {
    TypeMismatch(expected, got) as err => {
      let (head, index) = match location {
        Some(target) => target
        None => {
          guard self.registry.templates.get(self.decl.name) is Some(template) else {
            raise err
          }
          (
            template.keyword,
            if template.keyword is Symbol("test") {
              1 + template.params.length()
            } else {
              3
            },
          )
        }
      }
      if self.registry.token_location(head, target=Argument(index, false))
        is Some((doc, line, column, _)) {
        let expected = self.registry.privacy.local_type_name(doc, expected)
        let got = self.registry.privacy.local_type_name(doc, got)
        if self.capture is Some(_) {
          raise LambdaResultTypeAt(doc, line, column, expected, got)
        }
        if head is Symbol("test") {
          raise InvalidTestAt(
            doc,
            line,
            column,
            "test expects bool/T, got " + got,
          )
        }
        raise FunctionResultTypeAt(doc, line, column, expected, got)
      }
      raise err
    }
    err => raise err
  }
}

///|
priv enum CommandLiteral {
  Integer(Int32)
  InternedText(Int32)
}

///|
/// Follow only pure reads.
/// Keep the original slot for any use that cannot fold, especially repeated reads of a large integer.
fn Scope::command_literal(self : Scope, value : CheckedExpr) -> CommandLiteral? {
  guard self.registry.command_targets is Some(_) else { return None }
  guard value.ty is (I32 | TextType) else { return None }
  for op = value.op {
    match op {
      I32Const(n) => break Some(Integer(n))
      TextReference(index) => break Some(InternedText(index))
      LiteralGet(_, literal) => break Some(literal)
      CaptureGet(_, slot) => continue slot.initializer.op
      _ => break None
    }
  }
}

///|
priv enum LocalBinding {
  RuntimeLocal(Int32, ValueType, Form)
  LiteralLocal(Int32, CommandLiteral, Form)
  GenericAlias(FunctionTemplate, Form)
}

///|
priv struct Scope {
  active_loop : LoopScope?
  active_block : NamedBlockScope?
  capture : CaptureContext?
  records : TypeEnv
  extra_locals : Array[ValueType]
  known_callees : Map[Int32, KnownCallee]
  partial_returns : PartialReturns?
  inline_binding : (Int32, Int32)?
  param_count : Int32
  decl : Function
  returns : ReturnContext
  registry : FunctionRegistry
  checking_template : Bool
  locals : Map[String, LocalBinding]
}

///|
priv enum Instruction {
  Plain(String)
  I32Const(Int32)
  CaptureGet(Int32, CaptureSlot)
  LocalGet(Int32)
  LiteralGet(Int32, CommandLiteral)
  LocalSet(Int32)
  LocalTee(Int32)
  FromWords
  Word32(high~ : Bool)
  ReturnValue
  InlineExit
  TaggedCatch(Array[CatchArm])
  HandleSuspension(Array[ResumeHandler])
  ExitSequence
  DirectCall(Int32, (Int32, Int32)?)
  FunctionReference(Int32, String)
  GlobalAccess(String, Bool)
  // One checked operand per field.
  // Native multi-value packing instead consumes stack results and must keep its struct.new instruction.
  RecordNew(Int32)
  // A checked non-null record receiver.
  // Its evaluation can still trap.
  RecordRead(String)
  VariantNew(Int32, Int32)
  ArrayLiteral(String, LiteralStorage)
  ClosureNew(Int32)
  LambdaReference(Int32)
  LambdaCall(Int32, (Int32, Int32)?)
  TextReference(Int32)
  // An empty heap list leaves all results on the stack for BindNativeResults.
  ImportedPair(Int32, Array[Int32], Bool)
  ImportedProcedure(Int32)
  IndirectCall(String)
  IndirectProcedure(String)
  IndirectPair(String, Array[Int32], String?)
  ReferenceCall(String, (Int32, Int32)?)
  Conditional(Bool?, mut skip_arms~ : Bool?)
  BranchTable(Array[Int32])
  ResultBlock
  NamedBlock(Int32)
  PackContinuationResults
  BindNativeResults(Array[Int32?])
  BindBlockResults(Int32, Array[(Int32, ValueType)])
  ThenArm
  ElseArm
}

///|
priv struct CheckedExpr {
  ty : ValueType
  op : Instruction
  operands : Array[CheckedExpr]
}

///|
priv enum WatStep {
  Expression(CheckedExpr, Bool)
  DiscardValue(CheckedExpr)
  Write(String)
  EndProtection
  RestoreInlineTail(Bool)
}

///|
priv enum NativeResultStep {
  Evaluate(CheckedExpr, tail~ : Bool)
  OpenIf(Bool?)
  Otherwise
  EndIf
}

///|
// Plan both arms before writing any WAT.
// A single existing pair or early return needs the original pair-valued exit for the whole function.
fn FunctionRegistry::native_result_steps(
  self : FunctionRegistry,
  records : TypeEnv,
  body : CheckedExpr,
  results : NativeResults,
  command~ : Bool,
) -> Array[NativeResultStep]? {
  let steps : Array[NativeResultStep] = []
  fn peel_prefix(value : CheckedExpr) -> CheckedExpr {
    let mut current = value
    while true {
      if command {
        current = current.command_branch()
      }
      guard current.op is ResultBlock && current.operands is [.. prefix, last] else {
        break
      }
      for op in prefix {
        steps.push(Evaluate(op, tail=false))
      }
      current = last
    }
    current
  }
  let pending = [NativeResultStep::Evaluate(body, tail=true)]
  while pending.pop() is Some(step) {
    guard step is Evaluate(value, ..) else {
      steps.push(step)
      continue
    }
    let mut current = peel_prefix(value)
    if current.op is Conditional(hint, ..) &&
      current.operands is [condition, yes, no] {
      steps.push(Evaluate(condition, tail=false))
      steps.push(OpenIf(hint))
      pending.push(EndIf)
      pending.push(Evaluate(no.operands[0], tail=true))
      pending.push(Otherwise)
      pending.push(Evaluate(yes.operands[0], tail=true))
      continue
    }
    let mut forward = false
    for i, _ in results.heaps {
      if i > 0 {
        current = peel_prefix(current)
      }
      if self.fresh_pair_fields(records, current) is Some((left, right)) {
        steps.push(Evaluate(left, tail=false))
        current = right
      } else if i == 0 &&
        current.op
        is (DirectCall(_, _) | ImportedPair(_, _, _) | IndirectPair(_, _, _)) {
        forward = true
        break
      } else {
        return None
      }
    }
    steps.push(Evaluate(current, tail=forward))
  }
  let check = []
  for step in steps {
    if step is Evaluate(expr, ..) {
      check.push(expr)
    }
  }
  while check.pop() is Some(expr) {
    match expr.op {
      ReturnValue => return None
      HandleSuspension(arms) =>
        for arm in arms {
          check.push(arm.body)
        }
      _ => ()
    }
    check.append(expr.operands)
  }
  Some(steps)
}

///|
fn CheckedExpr::function_body(
  self : CheckedExpr,
  records : TypeEnv,
  locals : Array[ValueType],
  live : CommandReachability?,
  index : Int32,
) -> String {
  let out = StringBuilder()
  let layout = live.bind(kept => kept.locals.get(index))
  emit_locals(out, locals, layout)
  out.write_char(' ')
  self.emit(out, records, tail=true, live~, layout~)
  out.write_char(')')
  out.to_string()
}

///|
fn branch_hint(likely : Bool) -> String {
  let hint = if likely { "\\01" } else { "\\00" }
  " (@metadata.code.branch_hint \"\{hint}\")"
}

///|
/// A discarded strict expression emits its operands up to the exit in the current block.
/// A return there already leaves a polymorphic stack.
/// Other exits can be nested inside a typed Wasm block and need the synthetic unreachable that follows the block.
fn ends_in_return(prefix : ArrayView[CheckedExpr]) -> Bool {
  guard prefix is [.., statement] &&
    statement.op is Plain("drop") &&
    statement.operands is [exit] else {
    return false
  }
  let mut last = exit
  while last.op is ExitSequence && last.operands is [.., next] {
    last = next
  }
  last.op is ReturnValue
}

///|
fn CheckedExpr::emit(
  self : CheckedExpr,
  out : StringBuilder,
  records : TypeEnv,
  tail~ : Bool,
  live~ : CommandReachability?,
  layout~ : CommandLocals?,
  native_targets~ : Array[Int32]? = None,
  pair_entry~ : Bool = false,
) -> Unit {
  fn write_call(op : String, tail : Bool, site : (Int32, Int32)?) -> Unit {
    if tail {
      out.write_string("return_")
    }
    out.write_string(op)
    if !tail && site is Some((line, column)) {
      out.write_string(" (;dx.trap \{line} \{column};)")
    }
  }
  let mut protected_depth = 0
  let mut inline_tail = false
  let pending : Array[WatStep] = [Expression(self, tail)]
  fn sequence(items : ArrayView[CheckedExpr], tail : Bool) -> Unit {
    for i = items.length() - 1; i >= 0; i = i - 1 {
      pending.push(Expression(items[i], tail && i == items.length() - 1))
      if i > 0 {
        pending.push(Write(" "))
      }
    }
  }
  fn discard_operands(items : Array[CheckedExpr]) -> Unit {
    for i = items.length() - 1; i >= 0; i = i - 1 {
      pending.push(DiscardValue(items[i]))
      pending.push(Write(" "))
    }
  }
  // The enclosing expression already supplies the final closing paren.
  fn procedure(instruction : String) -> Unit {
    if live is None {
      out.write_string("block (result i32) (")
      pending.push(Write(") (i32.const 0)"))
    } else {
      pending.push(Write(") (i32.const 0"))
    }
    out.write_string(instruction)
  }
  while pending.pop() is Some(step) {
    let (expr, tail) = match step {
      RestoreInlineTail(previous) => {
        inline_tail = previous
        continue
      }
      EndProtection => {
        protected_depth -= 1
        continue
      }
      Write(text) => {
        out.write_string(text)
        continue
      }
      DiscardValue(value) => {
        let operand = if live is Some(_) {
          value.command_branch()
        } else {
          value
        }
        if live is Some(kept) {
          match operand.discard_action(kept.totals) {
            Omit => continue
            VisitOperands => {
              discard_operands(operand.operands)
              continue
            }
            Sequence(prefix, last) => {
              if !(last.op is Plain("unreachable") && ends_in_return(prefix)) {
                pending.push(DiscardValue(last))
                pending.push(Write(" "))
              }
              sequence(prefix, false)
              continue
            }
            ConditionOnly(condition) => {
              pending.push(DiscardValue(condition))
              continue
            }
            Branch(condition, yes, no, hint) => {
              // Leave neither arm's value on the stack.
              // Emit the condition first so the metadata stays adjacent to its if opcode.
              pending.push(Write("))"))
              pending.push(DiscardValue(no))
              pending.push(Write(") (else "))
              pending.push(DiscardValue(yes))
              pending.push(Write(" (if (then "))
              if hint is Some(likely) {
                pending.push(Write(branch_hint(likely)))
              }
              pending.push(Expression(condition, false))
              continue
            }
            Evaluate => ()
          }
        }
        if operand.op is ExitSequence {
          discard_operands(operand.operands)
        } else if live is Some(_) && operand.op is ReturnValue {
          pending.push(Expression(operand, false))
        } else {
          out.write_string("(drop ")
          pending.push(Write(")"))
          pending.push(Expression(operand, false))
        }
        continue
      }
      Expression(expr, tail) =>
        (if live is Some(_) { expr.command_branch() } else { expr }, tail)
    }
    if expr.op is ArrayLiteral(heap, ChunkedItems(slot)) {
      let expanded = chunked_literal(expr.ty, heap, slot, expr.operands)
      pending.push(Expression(expanded, tail))
      continue
    }
    // Folded WAT accepts a sequence of instructions even inside an operand.
    // ResultBlock has no branch target.
    // Its prefix leaves the stack unchanged and only the final expression inherits tail position.
    if live is Some(_) {
      if expr.op is LocalTee(slot) && local_index(layout, slot) < 0 {
        pending.push(Expression(expr.operands[0], false))
        continue
      }
      if expr.op is ResultBlock {
        if expr.operands is [.. prefix, last] &&
          last.op is Plain("unreachable") &&
          ends_in_return(prefix) {
          sequence(prefix, false)
        } else {
          sequence(expr.operands[:], tail)
        }
        continue
      }
      if (
          expr.op is Plain("drop") ||
          (expr.op is LocalSet(slot) && local_index(layout, slot) < 0)
        ) &&
        expr.operands is [value] {
        pending.push(DiscardValue(value))
        continue
      }
    }
    if expr.op is Conditional(Some(likely), ..) {
      // Emit the condition before the annotated if so the hint marks its opcode.
      pending.push(Write(")"))
      pending.push(Expression(expr.operands[2], tail))
      pending.push(Write(" "))
      pending.push(Expression(expr.operands[1], tail))
      pending.push(Write(" (if (result \{expr.ty.wat()}) "))
      pending.push(Write(branch_hint(likely)))
      pending.push(Expression(expr.operands[0], false))
      continue
    }
    // Result stores must run in the enclosing frame so a non-null local stays definitely initialized after the multi-result block.
    if !(expr.op is (BindBlockResults(_, _) | BindNativeResults(_))) {
      out.write_char('(')
      pending.push(Write(")"))
    }
    match expr.op {
      Word32(high~) => {
        out.write_string("i32.wrap_i64 ")
        if high {
          out.write_string("(i64.shr_u ")
          pending.push(Write(" (i64.const 32))"))
        }
        let source = expr.operands[0]
        if source.ty == F64 {
          out.write_string("(i64.reinterpret_f64 ")
          pending.push(Write(")"))
        }
        pending.push(Expression(source, false))
        continue
      }
      FromWords => {
        if expr.ty == F64 {
          out.write_string("f64.reinterpret_i64 (")
          pending.push(Write(")"))
        }
        out.write_string("i64.or (i64.shl (i64.extend_i32_u ")
        pending.push(Write(")"))
        pending.push(Expression(expr.operands[1], false))
        pending.push(Write(") (i64.const 32)) (i64.extend_i32_u "))
        pending.push(Expression(expr.operands[0], false))
        continue
      }
      ExitSequence => {
        // A chain of strict operations can have thousands of operands before the exit.
        // Emit one block for the chain so Wasm control nesting stays bounded.
        out.write_string("block (result i32)")
        pending.push(Write(" (unreachable)"))
        discard_operands(expr.operands)
        continue
      }
      HandleSuspension(arms) => {
        out.write_string("block $resumeDone")
        expr.ty.write_block_result(out)
        for i = arms.length() - 1; i >= 0; i = i - 1 {
          out.write_string(" (block $paused\{i}")
          for ty in arms[i].types {
            out.write_string(" (result " + ty.wat() + ")")
          }
          pending.push(Write(")"))
          pending.push(Expression(arms[i].body, tail))
          pending.push(Write(" (br $resumeDone "))
          for slot in arms[i].slots {
            pending.push(Write(" " + local_store(layout, slot)))
          }
          pending.push(Write(")"))
        }
        out.write_string(" (br $resumeDone ")
        pending.push(Write(")"))
        pending.push(Expression(expr.operands[0], false))
        continue
      }
      TaggedCatch(arms) => {
        out.write_string("block $tryDone (result " + expr.ty.wat() + ")")
        // Each arm exits its own block with the tag payload on the stack.
        for i = arms.length() - 1; i >= 0; i = i - 1 {
          out.write_string(" (block $caught" + i.to_string())
          match arms[i].kind {
            Tagged(tag, capture~) => {
              for ty in tag.payload {
                out.write_string(" (result " + ty.wat() + ")")
              }
              if capture {
                out.write_string(" (result (ref exn))")
              }
            }
            AllRef => out.write_string(" (result (ref exn))")
            All => ()
          }
        }
        out.write_string(" (try_table")
        for i, arm in arms {
          let clause = match arm.kind {
            Tagged(tag, capture~) =>
              (if capture { "catch_ref " } else { "catch " }) +
              tag.index.to_string()
            All => "catch_all"
            AllRef => "catch_all_ref"
          }
          out.write_string(" (" + clause + " $caught" + i.to_string() + ")")
        }
        out.write_string(" (br $tryDone ")
        for i = arms.length() - 1; i >= 0; i = i - 1 {
          pending.push(Write(")"))
          pending.push(Expression(expr.operands[i + 1], tail))
          pending.push(Write(" (br $tryDone "))
          for slot in arms[i].slots {
            pending.push(Write(" " + local_store(layout, slot) + " "))
          }
          pending.push(Write(")"))
        }
        pending.push(Write(")) (unreachable)"))
        pending.push(EndProtection)
        protected_depth += 1
        pending.push(Expression(expr.operands[0], false))
        continue
      }
      InlineExit if !inline_tail => out.write_string("br $block0")
      InlineExit | ReturnValue => {
        if pair_entry {
          out.write_string("br $valuesDone ")
        } else if native_targets is Some(_) {
          out.write_string("return (drop ")
          pending.push(Write(")"))
        } else {
          out.write_string("return ")
        }
        pending.push(Expression(expr.operands[0], protected_depth == 0))
        continue
      }
      CaptureGet(_, slot) if layout is Some(mapping) &&
        mapping.direct_captures is Some(_) => {
        out.write_string("local.get \{slot.field - 1}")
        continue
      }
      CaptureGet(index, slot) =>
        out.write_string("struct.get $env\{index} \{slot.field}")
      LocalGet(slot) | LiteralGet(slot, _) =>
        out.write_string("local.get \{local_index(layout, slot)}")
      LocalSet(slot) => out.write_string(local_store(layout, slot))
      LocalTee(slot) =>
        out.write_string("local.tee \{local_index(layout, slot)}")
      GlobalAccess(target, write) =>
        out.write_string(
          if write {
            "global.set " + target
          } else {
            "global.get " + target
          },
        )
      FunctionReference(_, target) => out.write_string("ref.func \{target}")
      RecordRead(op) => out.write_string(op)
      RecordNew(index) => out.write_string("struct.new $r\{index}")
      VariantNew(index, _) if !records.enums[index].has_payload =>
        out.write_string("struct.new $e\{index}")
      VariantNew(index, tag) => out.write_string("struct.new $e\{index}c\{tag}")
      ArrayLiteral(_, RepeatedByte(value)) => {
        out.write_string(
          "array.new $bytes (i32.const \{value}) (i32.const \{expr.operands.length()})",
        )
        continue
      }
      ArrayLiteral(_, PackedBytes(bytes)) => {
        let index = records.byte_segment(bytes)
        out.write_string(
          "array.new_data $bytes $byteData\{index} (i32.const 0) (i32.const \{bytes.length()})",
        )
        continue
      }
      ArrayLiteral(heap, _) =>
        out.write_string("array.new_fixed \{heap} \{expr.operands.length()}")
      ClosureNew(index) => out.write_string("struct.new $env\{index}")
      LambdaCall(index, site) => {
        write_call("call", tail && native_targets is None, site)
        out.write_string(" $direct\{index}")
      }
      LambdaReference(index) => out.write_string("ref.func $lambda\{index}")
      TextReference(index) =>
        out.write_string("ref.as_non_null (global.get $textLiteral\{index})")
      I32Const(n) => out.write_string("i32.const \{n}")
      Plain(text) => out.write_string(text)
      ImportedPair(index, heaps, normalize) => {
        let idx = if normalize {
          "$host\{index}"
        } else {
          emitted_index(live, index).to_string()
        }
        if tail && pair_entry {
          out.write_string("return_call \{idx}")
        } else {
          for record in heaps {
            out.write_string("struct.new $r\{record} (")
            pending.push(Write(")"))
          }
          out.write_string("call \{idx}")
        }
      }
      ImportedProcedure(index) => {
        let idx = emitted_index(live, index)
        if tail && native_targets is Some(_) {
          out.write_string("return_call \{idx}")
        } else {
          procedure("call \{idx}")
        }
      }
      DirectCall(idx, site) =>
        if tail && native_targets is Some(targets) {
          targets.push(idx)
          out.write_string("return_call $values\{idx}")
        } else {
          write_call("call", tail, site)
          out.write_string(" \{emitted_index(live, idx)}")
        }
      IndirectPair(signature, heaps, normalizer) =>
        if tail && pair_entry {
          out.write_string("return_call_indirect " + signature)
        } else {
          for record in heaps {
            out.write_string("struct.new $r\{record} (")
            pending.push(Write(")"))
          }
          if normalizer is Some(helper) {
            out.write_string("call \{helper} (")
            pending.push(Write(")"))
          }
          out.write_string("call_indirect " + signature)
        }
      IndirectProcedure(signature) =>
        if tail && native_targets is Some(_) && !pair_entry {
          out.write_string("return_call_indirect " + signature)
        } else {
          procedure("call_indirect " + signature)
        }
      IndirectCall(signature) => {
        if tail && native_targets is None {
          out.write_string("return_")
        } else if expr.ty == BoolType {
          out.write_string("i32.eqz (i32.eqz (")
          pending.push(Write("))"))
        }
        out.write_string("call_indirect " + signature)
      }
      ReferenceCall(sig, site) => {
        write_call("call_ref", tail && native_targets is None, site)
        out.write_string(" " + sig)
      }
      BranchTable(targets) => {
        // One exit block per arm.
        // A table entry is the depth of its arm.
        let count = expr.operands.length() - 2
        out.write_string("block (result \{expr.ty.wat()}) ")
        for _ in 0..<(count + 1) {
          out.write_string("(block ")
        }
        out.write_string("(br_table")
        for target in targets {
          out.write_string(" \{target}")
        }
        out.write_string(" \{count} ")
        pending.push(Expression(expr.operands[count + 1], tail))
        pending.push(Write(") "))
        for i = count - 1; i >= 0; i = i - 1 {
          pending.push(Write(")"))
          pending.push(Expression(expr.operands[i + 1], tail))
          pending.push(Write(") (br \{count-i} "))
        }
        pending.push(Write(")"))
        pending.push(Expression(expr.operands[0], false))
        continue
      }
      Conditional(_, ..) => out.write_string("if (result \{expr.ty.wat()})")
      BindNativeResults(slots) => {
        for slot in slots {
          let store = match slot {
            Some(index) => local_store(layout, index)
            None => "drop"
          }
          pending.push(Write(" " + store))
        }
        sequence(expr.operands[:], false)
        continue
      }
      BindBlockResults(depth, slots) => {
        out.write_string("(block $block\{depth} (result")
        // The emitter worklist runs in reverse, consuming the last result first.
        for (slot, ty) in slots {
          out.write_string(" " + ty.wat())
          pending.push(Write(" " + local_store(layout, slot)))
        }
        out.write_string(") (drop ")
        pending.push(Write(") unreachable)"))
        pending.push(Expression(expr.operands[0], false))
        continue
      }
      NamedBlock(0) => {
        // An explicit return can forward a tail call only when its enclosing immediate application also returns from the function.
        pending.push(RestoreInlineTail(inline_tail))
        inline_tail = tail
        out.write_string("block $block0 (result \{expr.ty.wat()})")
      }
      NamedBlock(depth) =>
        out.write_string("block $block\{depth} (result \{expr.ty.wat()})")
      ResultBlock | PackContinuationResults => {
        out.write_string("block")
        expr.ty.write_block_result(out)
      }
      ThenArm => out.write_string("then")
      ElseArm => out.write_string("else")
    }
    for i = expr.operands.length() - 1; i >= 0; i = i - 1 {
      let operand_tail = match expr.op {
        Conditional(_, ..) => i > 0
        ResultBlock | NamedBlock(_) | ThenArm | ElseArm =>
          i == expr.operands.length() - 1
        _ => false
      }
      pending.push(Expression(expr.operands[i], tail && operand_tail))
      pending.push(Write(" "))
    }
  }
}

///|
fn ValueType::widens_to(self : ValueType, target : ValueType) -> Bool {
  match self {
    NativeRef(_, _) =>
      target is (FuncRef | NonNullFuncRef) ||
      (target is Nullable(inner) && inner == self)
    NonNullFuncRef | Nullable(NativeRef(_, _)) => target is FuncRef
    _ => false
  }
}

///|
fn join_results(
  first : ValueType,
  next : ValueType,
) -> ValueType raise CompileError {
  if first is Never(_) {
    return next
  }
  if first.widens_to(next) {
    return next
  }
  if next.widens_to(first) {
    return first
  }
  if first != next &&
    first.is_function_reference() &&
    next.is_function_reference() {
    // Comparable reference types were handled above.
    // Distinct signatures share the abstract function heap type and keep the union of nullability.
    return if first is NativeRef(_, _) && next is NativeRef(_, _) {
      NonNullFuncRef
    } else {
      FuncRef
    }
  }
  if !(next is Never(_)) {
    require_type(next, first)
  }
  first
}

///|
fn FunctionRegistry::join_operands(
  self : FunctionRegistry,
  head : Form,
  index : Int32,
  first : ValueType,
  next : ValueType,
) -> ValueType raise CompileError {
  join_results(first, next) catch {
    TypeMismatch(_, _) as err =>
      raise self.argument_mismatch(head, index, first, next, err)
    err => raise err
  }
}

///|
fn CheckedExpr::as_result(
  self : CheckedExpr,
  expected : ValueType,
) -> CheckedExpr raise CompileError {
  if self.ty.widens_to(expected) {
    return { ..self, ty: expected, }
  }
  if !(self.ty is Never(_)) {
    require_type(self.ty, expected)
    return self
  }
  if expected is Never(_) {
    return { ..self, ty: expected, }
  }
  match self.op {
    Plain(_) | ReturnValue | InlineExit => { ..self, ty: expected, }
    _ =>
      {
        // A typed Wasm block still declares a stack result even if every path branches.
        ty: expected,
        op: ResultBlock,
        operands: [
          { ty: UnitType, op: Plain("drop"), operands: [self], },
          { ty: expected, op: Plain("unreachable"), operands: [], },
        ],
      }
  }
}

///|
fn Scope::strict_operand(
  self : Scope,
  form : Form,
  expected : ValueType,
) -> CheckedExpr raise CompileError {
  let operand = self.check_flow(form, hint=Some(expected))
  if !(operand.ty is Never(_)) {
    require_type(operand.ty, expected)
  }
  operand
}

///|
fn Scope::check(
  self : Scope,
  form : Form,
  hint~ : ValueType? = None,
  propagated_result~ : ValueType? = None,
) -> CheckedExpr raise CompileError {
  let expr = self.check_flow(form, hint~, propagated_result~)
  if expr.ty is Never(fallback) {
    expr.as_result(fallback)
  } else {
    expr
  }
}

///|
priv enum LetSequenceError {
  Arity
  BindingList
  Entry(Int32)
  Binder(Int32)
}

///|
fn expand_let_sequence(
  head : Form,
  args : ArrayView[Form],
  documents : Array[SourceDocument]?,
) -> Form raise CompileError {
  fn invalid(error : LetSequenceError) -> CompileError {
    guard source_anchor(documents, head) is Some((doc, start)) else {
      return if error is Arity {
        WrongArity("let/*", 2)
      } else {
        InvalidPattern
      }
    }
    let source = doc.source
    let mut at = start
    if !(error is Arity) {
      at = argument_offset(source, start, 0, false).unwrap_or(start)
      if error is (Entry(i) | Binder(i)) {
        // Only (list ...) has a written list head.
        // An entry itself may be a literal, so locate it from the surrounding sequence.
        let skip = if source[at] == '(' { 1 } else { 0 }
        at = argument_offset(source, at, i + skip, false).unwrap_or(at)
        if error is Binder(_) {
          at = argument_offset(source, at, 0, false).unwrap_or(at)
        }
      }
    }
    let (line, column) = source_position(source, at)
    let message = match error {
      Arity =>
        "let/* expects a binding list and a body. Use (let/* [(name value)] body)"
      BindingList => "let/* expects a binding list. Use [(name value)]"
      Entry(_) => "let/* entry expects a binding and a value. Use (name value)"
      Binder(_) =>
        "expected a name, (name type) or a destructuring pattern in let/*"
    }
    InvalidPatternAt(doc.name, line, column, message)
  }
  guard args is [bindings, body] else { raise invalid(Arity) }
  guard bindings is List([Symbol("list"), .. entries]) else {
    raise invalid(BindingList)
  }
  // Build inside out, but report the first malformed entry in source order.
  let mut problem : LetSequenceError? = None
  let mut nested = body
  for i = entries.length() - 1; i >= 0; i = i - 1 {
    guard entries[i] is List([binder, init]) else {
      problem = Some(Entry(i))
      continue
    }
    guard binder is (Symbol(_) | List([Symbol(_), _])) ||
      binder.is_binding_pattern() ||
      binder.annotated_pattern() is Some(_) else {
      problem = Some(Binder(i))
      continue
    }
    nested = List([Symbol("let"), binder, init, nested])
  }
  if problem is Some(error) {
    raise invalid(error)
  }
  nested
}

///|
fn Scope::check_do_prefix(
  self : Scope,
  prefix : ArrayView[Form],
) -> (Array[CheckedExpr], Int32?) raise CompileError {
  let operands = []
  let mut exit_at = None
  for form in prefix {
    let expr = self.check_flow(form)
    operands.push({ op: Plain("drop"), ty: UnitType, operands: [expr], })
    if exit_at is None && expr.ty is Never(_) {
      exit_at = Some(operands.length())
    }
  }
  (operands, exit_at)
}

///|
priv enum InitializerFrame {
  Binding(Form, ValueType?, ValueType?)
  Sequence(Array[CheckedExpr], Int32?)
}

///|
fn Scope::check_initializer(
  self : Scope,
  init : Form,
  hint~ : ValueType? = None,
) -> CheckedExpr raise CompileError {
  // A binder is invisible in its own initializer.
  // Descend in the current scope, carrying result hints, then resume each chain with its first value.
  guard init is List([Symbol("let" | "let/*" | "do"), ..]) else {
    return self.check_flow(init, hint~)
  }
  let parents : Array[InitializerFrame] = []
  let mut leaf = init
  let mut expected = hint
  while true {
    if leaf is List([Symbol("let/*") as head, .. args]) {
      leaf = expand_let_sequence(head, args, self.registry.documents)
      continue
    }
    if leaf is List([Symbol("do"), .. prefix, last]) {
      // Prefixes run on descent.
      // Only the tail inherits the result hint.
      let (operands, exit_at) = self.check_do_prefix(prefix)
      parents.push(Sequence(operands, exit_at))
      leaf = last
      continue
    }
    guard leaf
      is List(
        [
          Symbol("let"),
          binder,
          List([Symbol("let" | "let/*" | "do"), ..]) as child,
          _,
        ],
      ) else {
      break
    }
    let annotation = match binder {
      Symbol(_) => None
      List([Symbol(_), ty]) if !binder.is_binding_pattern() &&
        ty.first_type_hole() is None =>
        Some(self.records.resolve_type(ty, self.decl.bindings))
      _ => break
    }
    parents.push(Binding(leaf, expected, annotation))
    expected = annotation
    leaf = child
  }
  let mut value = self.check_flow(leaf, hint=expected)
  while parents.pop() is Some(frame) {
    match frame {
      Sequence(operands, exit_at) =>
        value = sequence_result(operands, exit_at, value)
      Binding(parent, hint, annotation) => {
        value = self.run_check(
          self.check_let_chain(
            parent,
            hint~,
            shared=None,
            first_value=Some((annotation, value)),
          ),
        )
        value = value.widen_for_hint(hint)
      }
    }
  }
  value
}

///|
fn Scope::check_let_chain(
  self : Scope,
  form : Form,
  hint~ : ValueType?,
  propagated_result~ : ValueType? = None,
  shared~ : ArmContext?,
  first_value~ : (ValueType?, CheckedExpr)? = None,
) -> CheckStep raise CompileError {
  let mut inner = { ..self, locals: self.locals.copy(), }
  let ops : Array[CheckedExpr] = []
  let mut next = form
  let mut exit_at = None
  let mut searched = false
  let mut candidate = None
  let mut lambda_uses = None
  let mut position = -1
  let mut callbacks = None
  let mut local_inputs = None
  let mut candidates = None
  fn needs_result(init : Form, name : String) -> Bool {
    guard init.may_infer_callback_result() else { return false }
    if candidates is None {
      candidates = Some(callback_candidates(form))
    }
    candidates is Some(names) && names.contains(name)
  }
  let mut inline_target = None
  let mut deferred = None
  let mut aliases : Array[(Form, Form)] = []
  fn final_call(binder : Form) -> LocalCall? {
    if !searched {
      candidate = single_chain_call(form)
      searched = true
    }
    match candidate {
      Some((target, call)) if physical_equal(target, binder) => Some(call)
      _ => None
    }
  }
  while next is List([Symbol("let"), binder, init, body]) {
    let chain = next
    position += 1
    next = body
    // A deferred lambda has no runtime value to copy.
    // Only skip aliases proven to feed the single call, before resolving generic names.
    if aliases.last() is Some((binding, _)) && physical_equal(binding, binder) {
      ignore(aliases.pop())
      continue
    }
    // Resolve before binding so shadowing and chains retain the original target.
    if binder is Symbol(local_name) &&
      local_name != "_" &&
      init is Symbol(target) &&
      inner.generic_callback(target) is Some(template) {
      if inner.registry.probe is Some(probe) &&
        (
          physical_equal(probe.token, binder) ||
          physical_equal(probe.token, init)
        ) {
        probe.local_signature(inner, template)
      }
      inner.observe_reference(init, target, function=template.keyword)
      inner.locals[local_name] = GenericAlias(template, binder)
      continue
    }
    if binder is Symbol(name) &&
      name != "_" &&
      init
      is List(
        [Symbol("variant/fn") as head, ..]
        | [Symbol("lambda") as head, List([Symbol("list")]), _],
      ) &&
      init.local_lambda_body()
      is Some(ConstructorLambda(construction, target, args, order)) {
      if lambda_uses is None {
        lambda_uses = Some(inner.local_lambda_uses(form))
      }
      // With no uses, check the original initializer for missing arguments.
      if lambda_uses is Some(uses) &&
        uses.get(position) is Some(usage) &&
        (usage.calls > 0 || usage.escapes) &&
        inner.local_constructor(
          binder,
          head,
          [],
          construction,
          target,
          args,
          order,
          ops,
        )
        is Some(t) {
        inner.locals[name] = GenericAlias(t, binder)
        continue
      }
    }
    if init is List([Symbol("lambda"), ..]) &&
      final_call(binder) is Some(call) &&
      inner.local_lambda_call(binder, init, call, hint) is Some(step) {
      // Freeze lexical names at the definition.
      // Later bindings and the arguments share the frame, but only the call sees their new names.
      deferred = Some(step)
      aliases = call.aliases
      if body is List([Symbol("let"), ..]) {
        inner = { ..inner, locals: inner.locals.copy(), }
      }
      continue
    }
    let (name, annotation, operand) = match binder {
      Symbol(name) | List([Symbol(name), _]) if physical_equal(chain, form) &&
        first_value is Some((ty, value)) => (name, ty, value)
      _ if binder.is_binding_pattern() => {
        let binding_exit = inner.bind_pattern(binder, init, ops)
        if exit_at is None {
          exit_at = binding_exit
        }
        continue
      }
      List([Symbol(name), annotation]) =>
        if annotation.first_type_hole() is Some(first) {
          let step = PartialAscribe(init, {
            slot: annotation,
            first,
            binder: Some(name),
          })
          (name, None, inner.run_check(step))
        } else {
          let ty = inner.records.resolve_type(annotation, inner.decl.bindings)
          let value = inner.check_initializer(init, hint=Some(ty))
          (name, Some(ty), value)
        }
      Symbol(name) => {
        let value = if name != "_" &&
          init is List([Symbol("lambda") as head, .. forms]) &&
          forms is [List([Symbol("list"), .. params]), ..] &&
          (params.any(p => p.needs_lambda_input()) || needs_result(init, name)) {
          if init.local_lambda_body() is Some(candidate) {
            if lambda_uses is None {
              lambda_uses = Some(inner.local_lambda_uses(form))
            }
            // An invocation can solve an inline callback's input from another argument even when there is only one call.
            if lambda_uses is Some(uses) &&
              uses.get(position) is Some(usage) &&
              (
                usage.calls > 1 ||
                (usage.calls == 1 && candidate is Invocation(_))
              ) &&
              !usage.escapes {
              let template = match candidate {
                ArrayOperation(op, args, inputs, annotation, source, order) =>
                  inner.local_array_operation(
                    binder, head, op, args, inputs, annotation, source, order, ops,
                  )
                FieldAccess(input, annotation, obj, field, setter) =>
                  inner.local_field_access(
                    binder, head, input, annotation, obj, field, setter, ops,
                  )
                Invocation(plan) =>
                  inner.local_invocation(binder, head, plan, ops)
                Projection(index) =>
                  Some(
                    inner.local_projection(
                      binder,
                      head,
                      params,
                      forms[1],
                      index,
                      ops,
                    ),
                  )
                ConstructorLambda(construction, target, args, order) =>
                  inner.local_constructor(
                    binder, head, params, construction, target, args, order, ops,
                  )
                Forward(target, args, direct) =>
                  inner.local_forwarder(
                    binder,
                    head,
                    params,
                    target,
                    args,
                    ops,
                    direct~,
                  )
              }
              if template is Some(t) {
                inner.locals[name] = GenericAlias(t, binder)
                continue
              }
            }
          }
          if callbacks is None {
            callbacks = Some(
              inner.single_callback_hints(chain, hint, propagated_result),
            )
          } else if local_inputs is None {
            // Pay for an index only when the chain needs a second lookup.
            local_inputs = Some(inner.local_callback_inputs(form))
          }
          if callbacks.bind(hints => hints.get(name)) is Some(slot) &&
            physical_equal(slot.binder, binder) {
            inner.run_check(
              inner.generic_operand_step(
                init,
                slot.pattern,
                slot.params,
                slot.known,
              ),
            )
          } else if inner.local_lambda_signature(
              name,
              params,
              body,
              infer_result=needs_result(init, name),
              first_input=match local_inputs {
                Some(index) if index.get(name) is Some((target, ty)) &&
                  physical_equal(target, binder) => Some(ty)
                _ => None
              },
            )
            is Some((signature, result_hint)) {
            inner.check_lambda(head, forms, Some(signature), result_hint~)
          } else {
            inner.check_initializer(init)
          }
        } else {
          inner.check_initializer(init)
        }
        (name, None, value)
      }
      _ => raise UnknownExpression
    }
    let value = if operand.ty is Never(fallback) {
      if exit_at is None {
        exit_at = Some(ops.length() + 1)
      }
      operand.as_result(annotation.unwrap_or(fallback))
    } else if annotation is Some(ty) {
      operand.as_result(ty) catch {
        TypeMismatch(expected, actual) as err => {
          // Skip the enclosing (name type) to reach the initializer, even when let/* has been expanded into synthetic let forms.
          guard binder is List([token, _]) &&
            inner.registry.token_location(token, target=Argument(0, true))
            is Some((doc, line, column, binding_name)) else {
            raise err
          }
          raise InitializerTypeAt(
            doc,
            line,
            column,
            binding_name,
            inner.registry.privacy.local_type_name(doc, expected),
            inner.registry.privacy.local_type_name(doc, actual),
          )
        }
        err => raise err
      }
    } else {
      operand
    }
    let token = match binder {
      List([token, _]) => token
      _ => binder
    }
    inner.registry.observe_type(token, value.ty)
    if name == "_" {
      ops.push({ ty: UnitType, op: Plain("drop"), operands: [value], })
    } else {
      let slot = inner.allocate_slot(value.ty)
      inner.locals[name] = if inner.command_literal(value) is Some(literal) {
        LiteralLocal(slot, literal, token)
      } else {
        RuntimeLocal(slot, value.ty, token)
      }
      inner.bind_callee(slot, value)
      ops.push({ ty: UnitType, op: LocalSet(slot), operands: [value], })
      if inner.registry.command_targets is Some(_) &&
        value.op is ClosureNew(index) &&
        inner.records.lambdas[index].source is Some(_) &&
        final_call(binder) is Some(call) &&
        call.callee is Symbol(name) {
        inline_target = Some((name, index))
      }
    }
  }
  if deferred is Some(step) {
    let result = inner.run_check(step)
    return Done(
      if ops.is_empty() {
        result
      } else {
        sequence_result(ops, exit_at, result)
      },
    )
  }
  // Intervening initializers must run before the call, in their own scopes.
  let caller = if inline_target is Some((name, index)) &&
    inner.locals.get(name) is Some(RuntimeLocal(slot, _, _)) {
    { ..inner, inline_binding: Some((slot, index)), }
  } else {
    inner
  }
  caller.check_sequence_tail(
    next,
    hint~,
    propagated_result~,
    shared~,
    ops,
    exit_at,
  )
}

///|
priv enum CheckStep {
  Branch(ArmContext, InferredArm)
  Expression(Form, ValueType?)
  Ascribe(Form, ValueType)
  PartialAscribe(Form, PartialAnnotation)
  Call(PendingCall)
  ApplyCallee(Form, Form, ArrayView[Form])
  InferApply(ImmediateApply)
  ApplyArguments(PendingApply)
  Construct(PendingConstructor)
  CopyRecord(Form, ArrayView[Form], ValueType?)
  Access(Form, Form, Form?)
  Done(CheckedExpr)
}

///|
priv enum CheckContinuation {
  Widen(ValueType)
  Require(ValueType)
  RequirePartial(PartialAnnotation)
  Argument(PendingCall)
  Callee(Form, ArrayView[Form])
  CallableArgument(PendingApply)
  ImmediateArgument(ImmediateApply)
  Field(PendingConstructor)
  RecordChanges(ArrayView[Form])
  FieldReceiver(Form, Form?)
  FieldValue(CheckedExpr, String, ValueType)
}

///|
fn Scope::check_flow(
  self : Scope,
  form : Form,
  hint~ : ValueType? = None,
  propagated_result~ : ValueType? = None,
) -> CheckedExpr raise CompileError {
  let value = match self.check_expression(form, hint~, propagated_result~) {
    Done(value) => value
    step => self.run_check(step)
  }
  value.widen_for_hint(hint)
}

///|
fn CheckedExpr::widen_for_hint(
  value : CheckedExpr,
  hint : ValueType?,
) -> CheckedExpr {
  if hint is Some(expected) && value.ty.widens_to(expected) {
    { ..value, ty: expected, }
  } else {
    value
  }
}

///|
fn Scope::run_check(
  self : Scope,
  initial : CheckStep,
) -> CheckedExpr raise CompileError {
  match self.check_steps(initial) {
    Ready(value) => value
    PendingCallResult(call) => self.finish_call(call)
    _ => abort("unexpected branch in expression checker")
  }
}

///|
fn Scope::check_steps(
  self : Scope,
  initial : CheckStep,
  constructor_context~ : ArmContext? = None,
) -> InferredArm raise CompileError {
  let stack : Array[CheckContinuation] = []
  for step = initial {
    let next = match step {
      Branch(context, arm) => {
        if arm is Branch(_) &&
          (
            (context.pending_array && context.array_hint is None) ||
            (
              context.record is Some(r) &&
              context.nominal_arguments[r.owner].length() <
              r.template.params.length()
            )
          ) {
          match stack.last() {
            Some(Argument(parent)) => {
              ignore(stack.pop())
              parent.deferred.push(
                (parent.next_argument(), PendingBranch(context, arm)),
              )
              continue Call(parent)
            }
            Some(Field(parent)) => {
              ignore(stack.pop())
              self.defer_field(parent, PendingBranch(context, arm))
              continue Construct(parent)
            }
            _ => ()
          }
        }
        Done(context.resolve(self, arm))
      }
      Expression(form, hint) => {
        if hint is Some(ty) {
          stack.push(Widen(ty))
        }
        self.check_expression(form, hint~)
      }
      PartialAscribe(form, annotation) => {
        stack.push(RequirePartial(annotation))
        self.begin_partial_annotation(form, annotation)
      }
      Ascribe(form, ty) => {
        stack.push(Require(ty))
        Expression(form, Some(ty))
      }
      Call(call) => {
        let i = call.next_argument()
        if i == call.args.length() {
          if call.contextual.length() < call.template.type_params.length() &&
            !call.template.result.parameters_bound(
              call.template.type_params,
              call.contextual,
            ) {
            match stack.last() {
              Some(Argument(parent)) => {
                ignore(stack.pop())
                continue Call(self.defer_call(parent, call))
              }
              Some(Field(parent)) => {
                ignore(stack.pop())
                self.defer_field(parent, Factory(call))
                continue Construct(parent)
              }
              None => return PendingCallResult(call)
              _ => ()
            }
          }
          Done(self.finish_call(call))
        } else if self.operand_needs_sibling(call, i) ||
          self.shares_callback_result(call, i) {
          call.deferred.push((i, ContextualOperand(self)))
          continue Call(call)
        } else {
          stack.push(Argument(call))
          self.call_operand(call, i)
        }
      }
      ApplyCallee(head, form, args) => {
        stack.push(Callee(head, args))
        Expression(form, None)
      }
      InferApply(call) => {
        let i = call.operands.length()
        if i == call.args.length() {
          let inline_args = if self.registry.command_targets is Some(_) {
            Some(call.operands)
          } else {
            None
          }
          let finish = call.definition.begin_lambda(
            call.token,
            call.forms,
            Some(call.signature),
            None,
            contract=None,
            resolved_inputs=true,
            inline_args~,
            immediate=call.immediate,
          )
          if inline_args is Some(_) {
            continue Done(finish())
          }
          ApplyArguments(
            self.prepare_apply(
              finish(),
              call.args,
              "apply",
              call.head,
              leading=call.leading,
              operands=call.operands,
            ),
          )
        } else {
          stack.push(ImmediateArgument(call))
          if call.partial_inputs[i] is Some(slot) {
            if self.empty_literal_hole(call.args[i], slot) is Some(hole) {
              raise self.missing_call_input(call, hole)
            }
            match self.partial_operand_step(call.args[i], slot) {
              Branch(context, arm) =>
                Done(
                  context.resolve(self, arm) catch {
                    err =>
                      raise match
                        self.missing_nominal_slot(context, slot, err) {
                        Some(hole) => self.missing_call_input(call, hole)
                        None => err
                      }
                  },
                )
              step => step
            }
          } else {
            Expression(call.args[i], call.signature[i])
          }
        }
      }
      ApplyArguments(call) => {
        let i = call.operands.length()
        if i == call.args.length() {
          Done(call.finish(self))
        } else {
          stack.push(CallableArgument(call))
          Expression(call.args[i], Some(call.signature[i]))
        }
      }
      CopyRecord(base, entries, hint) => {
        stack.push(RecordChanges(entries))
        Expression(base, hint)
      }
      Access(receiver, label, rhs) => {
        stack.push(FieldReceiver(label, rhs))
        Expression(receiver, None)
      }
      Construct(ctor) => {
        let i = ctor.operands.length() + ctor.deferred.length()
        if i == ctor.args.length() {
          ctor.prepare_callbacks()
          if stack.is_empty() && constructor_context is Some(context) {
            return self.finish_constructor_arm(ctor, context)
          }
          if ctor.types is Infer(_, template, _, bindings) &&
            bindings.length() < template.params.length() {
            match stack.last() {
              Some(Argument(parent)) => {
                ignore(stack.pop())
                parent.deferred.push(
                  (parent.next_argument(), PendingConstruction(ctor)),
                )
                continue Call(parent)
              }
              Some(Field(parent)) => {
                ignore(stack.pop())
                self.defer_field(parent, PendingConstruction(ctor))
                continue Construct(parent)
              }
              _ => ()
            }
          }
          Done(self.finish_constructor(ctor))
        } else if self.defer_contextual_field(ctor, i) {
          continue Construct(ctor)
        } else {
          stack.push(Field(ctor))
          self.constructor_operand(ctor, i)
        }
      }
      Done(value) =>
        match stack.pop() {
          None => return Ready(value)
          Some(Widen(ty)) =>
            Done(if value.ty.widens_to(ty) { { ..value, ty, } } else { value })
          Some(RequirePartial(annotation)) => {
            self.finish_partial_annotation(annotation, value.ty)
            Done(value)
          }
          Some(Require(ty)) =>
            if value.ty is Never(_) {
              Done({ ..value, ty: Never(ty), })
            } else {
              require_type(value.ty, ty)
              Done(value)
            }
          Some(Callee(head, args)) =>
            ApplyArguments(
              self.prepare_apply(value, args, "apply", head, leading=1),
            )
          Some(ImmediateArgument(call)) => {
            let i = call.operands.length()
            if call.signature[i] is Some(expected) {
              self.check_apply_argument(
                call.head,
                i,
                call.leading,
                expected,
                value,
              )
            } else if !(value.ty is Never(_)) {
              call.signature[i] = Some(value.ty)
            } else if call.partial_inputs[i] is Some(slot) &&
              slot.first_type_hole() is Some(hole) {
              raise self.missing_call_input(call, hole)
            }
            call.operands.push(value)
            InferApply(call)
          }
          Some(CallableArgument(call)) => {
            let i = call.operands.length()
            // Like throw_ref, resume_throw_ref accepts null and traps at execution.
            // Ordinary exception parameters stay non-null.
            if !(call.accepts_null_exception &&
              value.ty is Nullable(ExceptionRef)) {
              self.check_apply_argument(
                call.head,
                i,
                call.leading,
                call.signature[i],
                value,
              )
            }
            call.operands.push(value)
            ApplyArguments(call)
          }
          Some(RecordChanges(entries)) => Done(self.copy_record(value, entries))
          Some(FieldReceiver(label, rhs)) =>
            self.field_access(value, label, rhs, stack)
          Some(FieldValue(obj, op, ty)) => {
            if !(value.ty is Never(_)) {
              require_type(value.ty, ty)
            }
            let write = strict_operation(UnitType, Plain(op), [obj, value])
            if write.ty is Never(_) {
              Done(write)
            } else {
              Done({
                ty: UnitType,
                op: ResultBlock,
                operands: [
                  write,
                  { ty: UnitType, op: Plain("i32.const 0"), operands: [], },
                ],
              })
            }
          }
          Some(Field(ctor)) => {
            self.accept_field(ctor, value)
            Construct(ctor)
          }
          Some(Argument(call)) => {
            self.constrain_argument(call, call.next_argument(), value)
            call.operands.push(value)
            Call(call)
          }
        }
    }
    continue next
  }
}

///|
fn i32_constant(value : Int32) -> CheckedExpr {
  { ty: I32, op: I32Const(value), operands: [], }
}

///|
fn bool_constant(value : Bool) -> CheckedExpr {
  {
    ty: BoolType,
    op: Plain(if value { "i32.const 1" } else { "i32.const 0" }),
    operands: [],
  }
}

///|
fn Scope::check_expression(
  self : Scope,
  form : Form,
  hint~ : ValueType? = None,
  propagated_result~ : ValueType? = None,
  shared~ : ArmContext? = None,
) -> CheckStep raise CompileError {
  if form.variant_call() is Some(call) {
    return self.make_variant(call, hint~, propagated_result~)
  }
  let (form, source_callee) = match form {
    List([Symbol(name) as head, .. args]) if name.contains("/") => {
      guard self.visible_call_name(name) is Some(resolved) else {
        guard self.lexical_value(name) is Some(value) else {
          raise MissingImport(name)
        }
        self.observe_reference(head, name)
        self.registry.observe_type(head, value.ty)
        return ApplyArguments(self.prepare_apply(value, args, name, head))
      }
      if resolved == name {
        (form, None)
      } else {
        (List([Symbol(resolved), ..args]), Some(head))
      }
    }
    _ => (form, None)
  }
  let result : CheckedExpr = match form {
    List([Symbol("as"), .. args]) => {
      guard args is [annotation, value] else { raise WrongArity("as", 2) }
      if annotation.first_type_hole() is Some(first) {
        return PartialAscribe(value, { slot: annotation, first, binder: None, })
      }
      let ty = self.records.resolve_type(annotation, self.decl.bindings)
      return Ascribe(value, ty)
    }
    Text(value) => self.records.text_literal(value)
    List([Symbol("v128/literal"), .. args]) =>
      { ty: V128, op: Plain(v128_constant(args)), operands: [], }
    List(
      [
        Symbol(
          "i64/mul-wide"
          | "i64/mul-wide-unsigned"
          | "i64/add128"
          | "i64/sub128" as name,
        ),
        .. args,
      ],
    ) => self.check_wide_arithmetic(name, args)
    List([Symbol("i64/literal"), .. args]) => {
      let value = read_i64_literal(args)
      { ty: I64, op: Plain("i64.const " + value.to_string()), operands: [], }
    }
    List([Symbol("f32/literal" | "f64/literal" as op), .. args]) =>
      {
        ty: if op == "f32/literal" {
          F32
        } else {
          F64
        },
        op: Plain(float_constant(op, args)),
        operands: [],
      }
    List(
      [
        Symbol(
          "f64/high-bits"
          | "f64/low-bits"
          | "i64/high-bits"
          | "i64/low-bits" as name,
        ),
        .. args,
      ],
    ) => {
      guard args.length() == 1 else { raise WrongArity(name, 1) }
      let value = self.strict_operand(
        args[0],
        if name.has_prefix("i64/") {
          I64
        } else {
          F64
        },
      )
      strict_operation(I32, Word32(high=name.has_suffix("high-bits")), [value])
    }
    List([Symbol("f64/from-bits" | "i64/from-bits" as name), .. args]) => {
      guard args.length() == 2 else { raise WrongArity(name, 2) }
      let high = self.strict_operand(args[0], I32)
      let low = self.strict_operand(args[1], I32)
      strict_operation(
        if name == "f64/from-bits" {
          F64
        } else {
          I64
        },
        FromWords,
        [high, low],
      )
    }
    List([Symbol("text/="), .. args]) => {
      guard args.length() == 2 else { raise WrongArity("text/=", 2) }
      let left = self.strict_operand(args[0], TextType)
      let right = self.strict_operand(args[1], TextType)
      // Literal indices intern decoded UTF-16 contents in this type environment.
      if self.command_literal(left) is Some(InternedText(a)) &&
        self.command_literal(right) is Some(InternedText(b)) {
        bool_constant(a == b)
      } else {
        self.records.text_equal(left, right)
      }
    }
    List([Symbol("text/slice" | "text/from-code-units" as op), .. args]) => {
      guard args.length() == 3 else { raise WrongArity(op, 3) }
      let source = self.check(args[0])
      self.records.uses_text = true
      let helper = if op == "text/slice" {
        require_type(source.ty, TextType)
        self.records.uses_text_slice = true
        "$sliceText"
      } else {
        require_type(source.ty, self.records.array_type(I32))
        self.records.uses_text_from_units = true
        "$textFromUnits"
      }
      let start = self.check(args[1])
      require_type(start.ty, I32)
      let end = self.check(args[2])
      require_type(end.ty, I32)
      {
        ty: TextType,
        op: Plain("call " + helper),
        operands: [source, start, end],
      }
    }
    List([Symbol("text/code-unit-length"), value]) => {
      let receiver = self.check(value)
      require_type(receiver.ty, TextType)
      if self.command_literal(receiver) is Some(InternedText(slot)) {
        i32_constant(self.records.texts[slot].length())
      } else {
        { ty: I32, op: Plain("array.len"), operands: [receiver], }
      }
    }
    List([Symbol("text/code-unit-at"), value, index]) => {
      let receiver = self.check(value)
      require_type(receiver.ty, TextType)
      let position = self.check(index)
      require_type(position.ty, I32)
      // An invalid index must still trap when the expression executes.
      if self.command_literal(position) is Some(Integer(at)) &&
        self.command_literal(receiver) is Some(InternedText(slot)) {
        let text = self.records.texts[slot]
        if at >= 0 && at < text.length() {
          return Done(i32_constant(text[at].to_int()))
        }
      }
      {
        ty: I32,
        op: Plain("array.get_u $text"),
        operands: [receiver, position],
      }
    }
    List([Symbol("text/code-unit-length"), ..]) =>
      raise WrongArity("text/code-unit-length", 1)
    List([Symbol("text/code-unit-at"), ..]) =>
      raise WrongArity("text/code-unit-at", 2)
    Number(n) => i32_constant(i32_literal(n))
    List([Symbol("global/get" | "global/set" as op), .. args]) =>
      self.global_access(op, args)
    Boolean(b) => bool_constant(b)
    Symbol(name) => {
      let signature = match hint {
        Some(ClosureType(index, _)) =>
          Some(self.records.signatures[index].map(ty => Some(ty)))
        _ => None
      }
      self.lookup(form, name, signature)
    }
    List([Symbol("lambda") as head, .. args]) => {
      let signature = match hint {
        Some(ClosureType(index, _)) =>
          Some(self.records.signatures[index].map(ty => Some(ty)))
        _ => None
      }
      self.check_lambda(head, args, signature)
    }
    List(
      [
        Symbol("apply") as head,
        List([Symbol("lambda") as token, .. forms]),
        .. args,
      ],
    ) => return self.immediate_apply(head, token, forms, args, hint)
    List(
      [
        Symbol("apply") as head,
        List([Symbol("as"), slot, List([Symbol("lambda") as token, .. forms])]) as callee,
        .. args,
      ],
    ) => {
      guard slot.first_type_hole() is Some(first) &&
        self.immediate_context(forms, Some({ slot, first, binder: None, }))
        is Some(context) else {
        return ApplyCallee(head, callee, args)
      }
      return self.immediate_apply(
        head,
        token,
        forms,
        args,
        hint,
        immediate=Some(context),
      )
    }
    List([Symbol("apply") as head, Symbol(name) as token, .. args]) => {
      guard self.named_callback(name) is Some(template) else {
        return ApplyCallee(head, token, args)
      }
      self.observe_reference(token, name, function=template.keyword)
      return self.apply_template(
        head, token, template, args, hint, propagated_result,
      )
    }
    List([Symbol("apply") as head, callee, .. args]) => {
      if self.immediate_native_call(
          head,
          callee,
          args,
          hint,
          propagated_result,
          operation="apply",
        )
        is Some(step) {
        return step
      }
      return ApplyCallee(head, callee, args)
    }
    List([]) | List([Symbol("do")]) =>
      { ty: UnitType, op: Plain("i32.const 0"), operands: [], }
    List([Symbol("do"), .. prefix, last]) => {
      let (operands, exit_at) = self.check_do_prefix(prefix)
      return self.check_sequence_tail(
        last,
        hint~,
        propagated_result~,
        shared~,
        operands,
        exit_at,
      )
    }
    List([Symbol("try"), .. args]) => self.check_try(args, hint~)
    List([Symbol("rethrow"), .. args]) => {
      guard args is [arg] else { raise WrongArity("rethrow", 1) }
      let value = self.check_flow(arg, hint=Some(ExceptionRef))
      match value.ty {
        Never(_) | Nullable(ExceptionRef) => ()
        ty => require_type(ty, ExceptionRef)
      }
      let expr = strict_operation(UnitType, Plain("throw_ref"), [value])
      { ..expr, ty: Never(UnitType), }
    }
    List([Symbol("throw" | "cont/suspend" as name), .. args]) =>
      self.check_tag_operation(args, suspending=name == "cont/suspend")
    List([Symbol("trap") as head, .. args]) => {
      guard args.is_empty() else { raise WrongArity("trap", 0) }
      let instruction = self.mapped_instruction(head, "unreachable")
      { ty: Never(UnitType), op: Plain(instruction), operands: [], }
    }
    List([Symbol("block"), .. args]) => self.check_named_block(args, hint~)
    List([Symbol("leave"), .. args]) => self.check_leave(args)
    List([Symbol("break" | "continue" as name), .. args]) => {
      let target = self.loop_target(name, args)
      {
        ty: Never(UnitType),
        op: Plain("br $" + name + target.depth.to_string()),
        operands: [],
      }
    }
    List([Symbol("while") as head, .. args]) => self.check_while(head, args)
    List([Symbol("let/*") as head, .. args]) =>
      return self.check_expression(
        expand_let_sequence(head, args, self.registry.documents),
        hint~,
        propagated_result~,
        shared~,
      )
    List([Symbol("let"), _, _, _]) =>
      return self.check_let_chain(form, hint~, propagated_result~, shared~)
    List(
      [Symbol("and" | "or" | "bool/&&" | "bool/||" as name) as head, .. args],
    ) => self.short_circuit(head, name, args)
    List([Symbol("select") as head, .. args]) =>
      return self.check_select(head, args, hint~, shared~)
    List(
      [Symbol("if" | "if/likely" | "if/unlikely" as tag) as head, cond, yes, no],
    ) => {
      let context = shared.unwrap_or(ArmContext::new(hint, propagated_result))
      return Branch(
        context,
        self.check_conditional(head, tag, cond, yes, no, context),
      )
    }
    List([Symbol("if" | "if/likely" | "if/unlikely" as tag) as head, .. args]) =>
      raise self.registry.call_arity(head, tag, 3, args.length())
    List([Symbol("byte-array/literal"), .. items]) => self.byte_literal(items)
    List(
      [Symbol("byte-array/from-data" | "byte-array/init-data" as name), .. args],
    ) => self.byte_data_operation(name, args)
    List(
      [Symbol("array/from-elements" | "array/init-elements" as name), .. args],
    ) => self.array_elements_operation(name, args)
    List([Symbol("array/from-data"), .. args]) => self.array_from_data(args)
    List([Symbol("array/init-data"), .. args]) => self.array_init_data(args)
    List([Symbol("array/new-default"), .. args]) => {
      guard args is [annotation, size] else {
        raise WrongArity("array/new-default", 2)
      }
      let element = self.records.resolve_type(annotation, self.decl.bindings)
      guard element
        is (I32
        | I64
        | F32
        | F64
        | V128
        | BoolType
        | UnitType
        | FuncRef
        | Nullable(_)) else {
        raise NonDefaultableElement(element.name())
      }
      let length = self.strict_operand(size, I32)
      let index = self.records.array_index(element)
      strict_operation(
        self.records.array_type(element),
        Plain("array.new_default $a\{index}"),
        [length],
      )
    }
    List([Symbol("array/literal") as head, annotation, .. items]) =>
      self.array_literal(head, annotation, items, hint)
    List(
      [
        Symbol("method" | "method/static") as head,
        Symbol(owner),
        Symbol(label) as callee,
        .. args,
      ],
    ) =>
      return self.method_call(
        head, owner, label, callee, args, hint, propagated_result,
      )
    List([Symbol("variant/fn") as head, .. args]) => {
      let signature = match hint {
        Some(ClosureType(index, _)) =>
          Some(self.records.signatures[index].map(ty => Some(ty)))
        _ => None
      }
      self.variant_function(head, args, signature)
    }
    List([Symbol("table/copy" | "table/init" as op), .. args]) =>
      self.table_transfer(op, args)
    List([Symbol("table/call" | "table/call-values" as op) as head, .. args]) =>
      self.table_call(head, op, args)
    List([Symbol("elements/drop"), .. args]) => {
      guard args is [arg] else { raise WrongArity("elements/drop", 1) }
      let id = self.registry.tables.segment(arg)
      CheckedExpr::{
        ty: UnitType,
        op: Plain("elem.drop $segment\{id}"),
        operands: [],
      }.with_unit_result()
    }
    List([Symbol("table/get"), .. args]) => {
      guard args is [table, index] else { raise WrongArity("table/get", 2) }
      guard table is Symbol(name) else { raise InvalidTable }
      let id = self.registry.tables.index(name)
      strict_operation(
        self.table_element_type(name),
        Plain("table.get \{id}"),
        [self.strict_operand(index, I32)],
      )
    }
    List([Symbol("table/fill"), .. args]) => {
      guard args is [table, start, value, count] else {
        raise WrongArity("table/fill", 4)
      }
      guard table is Symbol(name) else { raise InvalidTable }
      let id = self.registry.tables.index(name)
      strict_operation(UnitType, Plain("table.fill \{id}"), [
        self.strict_operand(start, I32),
        self.strict_operand(value, self.table_element_type(name)),
        self.strict_operand(count, I32),
      ]).with_unit_result()
    }
    List([Symbol("table/grow"), .. args]) => {
      guard args is [table, value, count] else {
        raise WrongArity("table/grow", 3)
      }
      guard table is Symbol(name) else { raise InvalidTable }
      let id = self.registry.tables.index(name)
      strict_operation(I32, Plain("table.grow \{id}"), [
        self.strict_operand(value, self.table_element_type(name)),
        self.strict_operand(count, I32),
      ])
    }
    List([Symbol("table/set"), .. args]) => {
      guard args is [table, index, value] else {
        raise WrongArity("table/set", 3)
      }
      guard table is Symbol(name) else { raise InvalidTable }
      let id = self.registry.tables.index(name)
      strict_operation(UnitType, Plain("table.set \{id}"), [
        self.strict_operand(index, I32),
        self.strict_operand(value, self.table_element_type(name)),
      ]).with_unit_result()
    }
    List([Symbol("cont/new"), .. args]) => {
      guard args is [source] else { raise WrongArity("cont/new", 1) }
      // cont.new accepts nullable function references and traps on null.
      let callback = match hint {
        Some(Continuation(i, _) | Nullable(Continuation(i, _))) =>
          Some(
            Nullable(
              self.records.native_type(self.records.native_signatures[i]),
            ),
          )
        _ => None
      }
      self.new_continuation(self.check_native_operand(source, callback, shared))
    }
    List(
      [
        Symbol("cont/resume-throw" | "cont/switch" as name) as head,
        target,
        Symbol(tag),
        .. args,
      ],
    ) =>
      return ApplyArguments(
        self.prepare_apply(
          self.check_flow(target),
          args,
          name,
          source_callee.unwrap_or(head),
          leading=2,
          continuation=true,
          tag=Some(
            if name == "cont/switch" {
              self.wasm_tag(tag)
            } else {
              self.exception_tag(tag)
            },
          ),
        ),
      )
    List([Symbol("cont/resume-throw" | "cont/switch"), _, _, ..]) =>
      raise InvalidTag
    List([Symbol("cont/resume-throw" | "cont/switch" as name), ..]) =>
      raise WrongArity(name, 2)
    List(
      [
        Symbol("cont/resume" | "cont/bind" | "cont/resume-throw-ref" as name) as head,
        target,
        .. args,
      ],
    ) => {
      let token = source_callee.unwrap_or(head)
      if name is ("cont/resume" | "cont/bind") &&
        target is List([Symbol(ctor), source]) &&
        self.visible_call_name(ctor) is Some("cont/new") &&
        self.immediate_native_call(
          token,
          source,
          args,
          hint,
          propagated_result,
          operation=name,
        )
        is Some(step) {
        return step
      }
      return ApplyArguments(
        self.prepare_apply(
          self.check_flow(target),
          args,
          name,
          token,
          leading=1,
          continuation=true,
        ),
      )
    }
    List(
      [Symbol("cont/resume" | "cont/bind" | "cont/resume-throw-ref" as name)],
    ) => raise WrongArity(name, 1)
    List([Symbol("ref/func" | "ref/values" as kind), .. args]) =>
      self.native_reference(
        kind,
        args,
        hint,
        partial=shared.bind(ctx => ctx.native),
      )
    List([Symbol("ref/null"), .. args]) => {
      guard args is [annotation] else { raise WrongArity("ref/null", 1) }
      let ty = self.records.resolve_type(annotation, self.decl.bindings)
      let nullable = ty.nullable_type()
      {
        ty: nullable,
        op: Plain("ref.null " + ty.heap_name().unwrap()),
        operands: [],
      }
    }
    List([Symbol("ref/nullable" | "ref/require-non-null" as op), .. args]) => {
      guard args is [arg] else { raise WrongArity(op, 1) }
      let operand_hint = match (op, hint) {
        ("ref/nullable", Some(Nullable(inner))) => Some(inner)
        ("ref/require-non-null", Some(inner)) if inner.heap_name() is Some(_) =>
          Some(Nullable(inner))
        _ => None
      }
      let value = self.check_native_operand(arg, operand_hint, shared)
      if value.ty is Never(_) {
        return Done(value)
      }
      if op == "ref/nullable" {
        {
          ..value,
          ty: if value.ty is NonNullFuncRef {
            FuncRef
          } else {
            value.ty.nullable_type()
          },
        }
      } else {
        guard value.ty.non_null_type() is Some(inner) else {
          raise ExpectedNullable(value.ty.name())
        }
        { ty: inner, op: Plain("ref.as_non_null"), operands: [value], }
      }
    }
    List([Symbol("ref/cast" | "ref/test" as op), .. args]) => {
      guard args is [annotation, arg] else { raise WrongArity(op, 2) }
      let target = self.records.resolve_type(annotation, self.decl.bindings)
      let heap = match target {
        Nullable(inner) => inner
        other => other
      }
      let supported = match heap {
        NativeRef(_, _) => self.records.is_callback_cast_target(heap)
        EqRef | I31Ref | AbstractArrayRef | AbstractStructRef => true
        _ => self.records.has_concrete_cast_type(heap)
      }
      guard supported else { raise InvalidCastTarget(target.name()) }
      let value = self.check_flow(arg)
      if value.ty is Never(_) {
        return Done(value)
      }
      if heap is NativeRef(_, _) {
        guard value.ty.is_function_reference() else {
          raise TypeMismatch("funcref", value.ty.name())
        }
      } else if !value.ty.is_eq_reference() {
        raise ExpectedGCReference(value.ty.name())
      }
      if op == "ref/test" {
        {
          ty: BoolType,
          op: Plain("ref.test " + target.wat()),
          operands: [value],
        }
      } else {
        {
          ty: target,
          op: Plain("ref.cast " + target.wat()),
          operands: [value],
        }
      }
    }
    List([Symbol("eq/of-ref"), .. args]) => {
      guard args is [arg] else { raise WrongArity("eq/of-ref", 1) }
      let value = self.check_flow(arg)
      if value.ty is Never(_) {
        return Done(value)
      }
      guard value.ty.is_eq_reference() else {
        raise ExpectedGCReference(value.ty.name())
      }
      {
        ..value,
        ty: if value.ty is Nullable(_) {
          Nullable(EqRef)
        } else {
          EqRef
        },
      }
    }
    List([Symbol("ref/same"), .. args]) => {
      guard args.length() == 2 else { raise WrongArity("ref/same", 2) }
      let operands = []
      let mut hint = None
      for arg in args {
        let value = self.check_flow(arg, hint~)
        if !(value.ty is Never(_)) {
          guard value.ty.is_eq_reference() else {
            raise ExpectedGCReference(value.ty.name())
          }
          if hint is Some(expected) {
            require_type(value.ty, expected)
          }
          hint = Some(value.ty)
        }
        operands.push(value)
      }
      strict_operation(BoolType, Plain("ref.eq"), operands)
    }
    List([Symbol("ref/null-func"), .. args]) => {
      guard args is [] else { raise WrongArity("ref/null-func", 0) }
      { ty: FuncRef, op: Plain("ref.null func"), operands: [], }
    }
    List([Symbol("ref/is-null"), .. args]) => {
      guard args is [value] else { raise WrongArity("ref/is-null", 1) }
      let operand = self.check_flow(value)
      guard operand.ty
        is (Nullable(_) | FuncRef | NonNullFuncRef | NativeRef(_, _) | Never(_)) else {
        raise ExpectedNullable(operand.ty.name())
      }
      strict_operation(BoolType, Plain("ref.is_null"), [operand])
    }
    List([Symbol("table/size"), .. args]) => {
      guard args is [arg] else { raise WrongArity("table/size", 1) }
      guard arg is Symbol(name) else { raise InvalidTable }
      let index = self.registry.tables.index(name)
      { ty: I32, op: Plain("table.size \{index}"), operands: [], }
    }
    List([Symbol("return") as head, .. args]) => {
      guard args is [arg] else { raise WrongArity("return", 1) }
      if self.partial_returns is Some(returns) {
        return Done(returns.check_exit(self, head, arg))
      }
      let value = self.check_flow(arg, hint=self.returns.ty)
      if value.ty is Never(_) {
        return Done(value)
      }
      self.observe_result(value.ty, Some((head, 0)))
      {
        ty: Never(UnitType),
        op: self.exit_instruction(ReturnValue),
        operands: [value],
      }
    }
    List([Symbol("raise") as head, .. args]) => {
      guard args.length() == 1 else { raise WrongArity("raise", 1) }
      self.check_raise(head, args, shared)
    }
    List([Symbol("try/option") as head, .. args]) =>
      match args {
        [arg] => self.check_try_option(head, arg, hint)
        [arg, Keyword("error"), _] =>
          self.check_try_option(head, arg, hint, fallback=args[2:])
        [_, Keyword(_), ..] =>
          raise self.registry.label_error(
            head,
            Argument(1, false),
            "expected :error followed by one expression",
          )
        _ => raise WrongArity("try/option", 1)
      }
    List([Symbol("try/result") as head, .. args]) =>
      match args {
        [arg] => self.check_try_result(head, arg, hint)
        [arg, Keyword("map-error"), mapper] =>
          self.check_mapped_result(head, arg, mapper, hint)
        [_, Keyword(_), ..] =>
          raise self.registry.label_error(
            head,
            Argument(1, false),
            "expected :map-error followed by one callback",
          )
        _ => raise WrongArity("try/result", 1)
      }
    List([Symbol("match") as head, input, .. arms]) => {
      let context = shared.unwrap_or(ArmContext::new(hint, propagated_result))
      let arm = self.check_match(head, input, arms, context) catch {
        MissingCase(subject, witness) as err =>
          match self.registry.token_location(head) {
            Some((doc, line, column, _)) =>
              raise MissingCaseAt(
                doc,
                line,
                column,
                self.registry.privacy.local_type_name(doc, subject),
                witness,
              )
            None => raise err
          }
        err => raise err
      }
      return Branch(context, arm)
    }
    List([Symbol("new") as head, List([Keyword("fields"), ..]) as fields]) => {
      guard hint is Some(ty) else { raise CannotInfer("record type") }
      guard ty is Record(_, _) else { raise ExpectedRecord(ty.name()) }
      return self.known_record(head, ty, [fields][:])
    }
    List([Symbol("new") as head, annotation, .. args]) =>
      return self.make_record(head, annotation, args, hint~)
    List([Symbol("with"), .. args]) => {
      guard args is [base, changes] else { raise WrongArity("with", 2) }
      guard changes is List([Keyword("fields"), .. entries]) &&
        entries.length() % 2 == 0 else {
        raise InvalidRecord
      }
      return CopyRecord(base, entries, hint)
    }
    List([Symbol("get"), receiver, Symbol(_) as label]) =>
      return Access(receiver, label, None)
    List([Symbol("set"), receiver, Symbol(_) as label, value]) =>
      return Access(receiver, label, Some(value))
    List([List([Symbol(name) as callee, .. annotations]), .. args]) => {
      guard self.visible_call_name(name) is Some(resolved) else {
        raise MissingImport(name)
      }
      if self.lexical_value(name) is Some(value) {
        if !annotations.is_empty() {
          raise self.registry.call_arity(
            callee,
            name,
            0,
            annotations.length(),
            type_arguments=true,
          )
        }
        self.observe_reference(callee, name)
        self.registry.observe_type(callee, value.ty)
        return ApplyArguments(self.prepare_apply(value, args, name, callee))
      }
      return self.begin_call(
        resolved,
        callee,
        Some(annotations),
        args,
        hint~,
        propagated_result~,
      )
    }
    List([Symbol(name) as head, .. args]) => {
      if memory_instruction(name) is Some(ins) {
        return Done(
          match ins {
            Basic(op, arity, value_type) =>
              self.memory_access(name, args, op, arity, value_type)
            Atomic(op, arity, value_type, width, returns_old) =>
              self.memory_access(
                name,
                args,
                op,
                arity,
                value_type,
                returns_old~,
                atomic_width=width,
              )
            Lane(op, lanes, result) =>
              self.memory_lane(name, args, op, lanes, result)
          },
        )
      }
      if byte_instruction(name) is Some((op, types, result)) {
        return Done(self.byte_operation(name, op, types, result, args))
      }
      if array_arity(name) is Some(arity) {
        return Done(self.array_operation(name, arity, args, hint))
      }
      if lane_instruction(name) is Some(ins) {
        return Done(self.check_lane(name, ins, args))
      }
      let callee = source_callee.unwrap_or(head)
      if scalar_op(name) is Some((op, input, result, arity)) {
        guard args.length() == arity else {
          raise self.registry.call_arity(callee, name, arity, args.length())
        }
        let operands = []
        for i, arg in args {
          operands.push(self.checked_operand(callee, i, arg, input))
        }
        let instruction = self.mapped_instruction(callee, op)
        return Done(strict_operation(result, Plain(instruction), operands))
      }
      if !self.has_module_operator(name) &&
        opcode(name) is Some((op, input, result)) {
        return Done(self.check_binary(callee, name, op, input, result, args))
      }
      let written = match callee {
        Symbol(s) => s
        _ => name
      }
      if self.lexical_value(written) is Some(value) {
        self.observe_reference(callee, written)
        self.registry.observe_type(callee, value.ty)
        return ApplyArguments(self.prepare_apply(value, args, written, callee))
      }
      return self.begin_call(
        name,
        callee,
        None,
        args,
        hint~,
        propagated_result~,
      )
    }
    _ => raise UnknownExpression
  }
  Done(result)
}

///|
/// Select one component of a fresh aggregate without allocating it.
/// Earlier statements may have already saved reordered fields.
fn Scope::project_operand(
  self : Scope,
  items : Array[CheckedExpr],
  at : Int32,
  prefix : Array[CheckedExpr],
) -> CheckedExpr {
  let mut selected = items[at]
  let mut saved = false
  for i, item in items {
    if i == at || item.discardable_leaf() {
      continue
    }
    // Save even a simple read before later effects can change its value.
    if i > at && !saved {
      saved = true
      let slot = self.allocate_slot(selected.ty)
      prefix.push({ ty: UnitType, op: LocalSet(slot), operands: [selected], })
      selected = { ty: selected.ty, op: LocalGet(slot), operands: [], }
    }
    prefix.push({ ty: UnitType, op: Plain("drop"), operands: [item], })
  }
  if prefix.is_empty() {
    selected
  } else {
    sequence_result(prefix, None, selected)
  }
}

///|
fn Scope::ordered_operation(
  self : Scope,
  operation : CheckedExpr,
  order : Array[Int32],
) -> CheckedExpr {
  // strict_operation has already truncated the source sequence at the first exit.
  if operation.ty is Never(_) {
    return operation
  }
  let operands = operation.operands
  // Evaluate written operands once, then load their slots in storage order.
  let slots = operands.copy()
  if self.registry.command_targets is Some(_) &&
    operands.all(value => value.discardable_leaf()) {
    // No initializer can change a value read by another initializer.
    for i, value in operands {
      slots[order[i]] = value
    }
    return { ..operation, operands: slots, }
  }
  let stores = []
  for i, value in operands {
    let slot = self.allocate_slot(value.ty)
    stores.push({ ty: UnitType, op: LocalSet(slot), operands: [value], })
    slots[order[i]] = { ty: value.ty, op: LocalGet(slot), operands: [], }
  }
  sequence_result(stores, None, { ..operation, operands: slots, })
}

///|
fn strict_operation(
  ty : ValueType,
  op : Instruction,
  operands : Array[CheckedExpr],
) -> CheckedExpr {
  // The source checker has visited every operand.
  // Emit effects only through the first exit.
  for i, operand in operands {
    if operand.ty is Never(_) {
      if i == 0 {
        return { ..operand, ty: Never(ty), }
      }
      return {
        ty: Never(ty),
        op: ExitSequence,
        operands: operands[:i + 1].to_owned(),
      }
    }
  }
  { ty, op, operands, }
}

///|
fn Scope::require_operand_type(
  self : Scope,
  head : Form,
  index : Int32,
  ty : ValueType,
  expected : ValueType,
) -> Unit raise CompileError {
  if !(ty is Never(_)) && ty != expected {
    raise self.registry.argument_mismatch(
      head,
      index,
      expected,
      ty,
      TypeMismatch(expected.name(), ty.name()),
    )
  }
}

///|
fn Scope::checked_operand(
  self : Scope,
  head : Form,
  index : Int32,
  form : Form,
  expected : ValueType,
) -> CheckedExpr raise CompileError {
  let value = self.check_flow(form, hint=Some(expected))
  self.require_operand_type(head, index, value.ty, expected)
  value
}

///|
fn Scope::check_select(
  self : Scope,
  head : Form,
  args : ArrayView[Form],
  hint~ : ValueType?,
  shared~ : ArmContext?,
) -> CheckStep raise CompileError {
  guard args is [yes, no, condition] else {
    raise self.registry.call_arity(head, "select", 3, args.length())
  }
  let (context, partial) = match shared {
    Some(ctx) if ctx.record is Some(_) ||
      ctx.callback is Some(_) ||
      ctx.native is Some(_) ||
      !ctx.nominal_arguments.is_empty() => (ctx, true)
    Some(ctx) => (ArmContext::new(hint, None, slot=ctx.slot), false)
    None => (ArmContext::new(hint, None), false)
  }
  let first = context.check_arm(self, yes)
  let second = if !partial && first is Ready(value) {
    let expected = if value.ty is Never(_) { hint } else { Some(value.ty) }
    InferredArm::Ready(self.check_flow(no, hint=expected))
  } else {
    context.check_arm(self, no)
  }
  fn finish() -> CheckedExpr raise CompileError {
    let left = context.resolve(self, first)
    let right = context.resolve(self, second)
    let ty = match self.registry.join_operands(head, 1, left.ty, right.ty) {
      Never(fallback) => hint.unwrap_or(fallback)
      ty => ty
    }
    let cond = self.checked_operand(head, 2, condition, BoolType)
    let op = match ty {
      I32
      | I64
      | F32
      | F64
      | V128
      | BoolType
      | UnitType
      | Rigid(_)
      | Constrained(_, _)
      | Projection(_, _, _) => "select"
      _ => "select (result " + ty.wat() + ")"
    }
    strict_operation(ty, Plain(op), [left, right, cond])
  }
  if !partial &&
    context.pending_array &&
    context.array_hint is None &&
    shared is Some(outer) {
    // Only borrow evidence after both operands have been checked.
    // An eager operand can exit before the select produces a value.
    outer.pending_array = true
    return Branch(
      outer,
      outer.lower(() => {
        context.array_hint = outer.array_hint
        finish()
      }),
    )
  }
  if partial || (context.pending_array && context.array_hint is None) {
    Branch(context, context.lower(finish))
  } else {
    Done(finish())
  }
}

///|
priv enum ConditionalStep {
  Visit(Form, ValueType?)
  CheckCondition(Form)
  JoinBranches(Form, String)
}

///|
priv enum CheckedConditionalStep {
  Condition(CheckedExpr)
  ResultArm(InferredArm)
  JoinBranches(Form, String)
}

///|
fn Scope::check_conditional(
  self : Scope,
  head : Form,
  tag : String,
  cond : Form,
  yes : Form,
  no : Form,
  context : ArmContext,
) -> InferredArm raise CompileError {
  let hint = context.hint
  let pending : Array[ConditionalStep] = [
    JoinBranches(head, tag),
    Visit(no, hint),
    Visit(yes, hint),
    CheckCondition(head),
    Visit(cond, Some(BoolType)),
  ]
  let values : Array[CheckedExpr] = []
  // A later leaf can supply type arguments for an earlier constructor.
  // Replay the checked leaves in postorder to retain the original branch tree.
  let collecting = hint is None
  let replay : Array[CheckedConditionalStep] = []
  fn join(head : Form, tag : String) -> Unit raise CompileError {
    let alternative = values.pop().unwrap()
    let consequent = values.pop().unwrap()
    let condition = values.pop().unwrap()
    let ty = self.registry.join_operands(head, 2, consequent.ty, alternative.ty)
    values.push(
      checked_if(
        condition,
        consequent.as_result(ty),
        alternative.as_result(ty),
        likely=match tag {
          "if/likely" => Some(true)
          "if/unlikely" => Some(false)
          _ => None
        },
      ),
    )
  }
  while !pending.is_empty() {
    let step = pending.pop().unwrap()
    match step {
      Visit(form, Some(expected)) if collecting =>
        replay.push(Condition(self.check_flow(form, hint=Some(expected))))
      Visit(
        List(
          [
            Symbol("if" | "if/likely" | "if/unlikely" as child) as child_head,
            condition,
            consequent,
            alternative,
          ],
        ),
        branch_hint,
      ) if child == "if" || self.visible_call_name(child) == Some(child) => {
        pending.push(JoinBranches(child_head, child))
        pending.push(Visit(alternative, branch_hint))
        pending.push(Visit(consequent, branch_hint))
        pending.push(CheckCondition(child_head))
        pending.push(Visit(condition, Some(BoolType)))
      }
      Visit(form, None) if collecting =>
        replay.push(ResultArm(context.check_arm(self, form)))
      CheckCondition(head) if collecting => {
        guard replay.last() is Some(Condition(condition)) else {
          abort("missing conditional operand")
        }
        self.require_operand_type(head, 0, condition.ty, BoolType)
      }
      JoinBranches(head, tag) if collecting =>
        replay.push(JoinBranches(head, tag))
      Visit(form, expected) => values.push(self.check_flow(form, hint=expected))
      CheckCondition(head) =>
        self.require_operand_type(
          head,
          0,
          values[values.length() - 1].ty,
          BoolType,
        )
      JoinBranches(head, tag) => join(head, tag)
    }
  }
  if !collecting {
    return Ready(values[0])
  }
  context.lower(() => {
    for step in replay {
      match step {
        Condition(value) => values.push(value)
        ResultArm(arm) => values.push(context.resolve(self, arm))
        JoinBranches(head, tag) => join(head, tag)
      }
    }
    values[0]
  })
}

///|
priv enum BinaryStep {
  Operand(Form, ValueType, Form, Int32)
  Finish(String, ValueType, ValueType, Form, Int32)
}

///|
fn Scope::binary_operands(
  self : Scope,
  head : Form,
  name : String,
  args : ArrayView[Form],
) -> (Form, Form) raise CompileError {
  guard args is [a, b] else {
    if name == "+" && self.registry.documents is None {
      raise ExpectedBinaryAdd
    }
    raise self.registry.call_arity(head, name, 2, args.length())
  }
  (a, b)
}

///|
fn Scope::has_module_operator(self : Scope, name : String) -> Bool {
  module_operator_symbol(name[:]) &&
  self.registry.privacy.scopes.get(self.decl.name) is Some(names) &&
  names.contains(name)
}

///|
// Nested expressions still use source spellings.
// A namespace can replace an unqualified operator or redirect a qualified built-in name.
fn Scope::visible_binary_opcode(
  self : Scope,
  name : String,
) -> (String, ValueType, ValueType)? {
  guard opcode(name) is Some(op) &&
    !self.has_module_operator(name) &&
    (!name.contains("/") || self.visible_call_name(name) == Some(name)) else {
    return None
  }
  Some(op)
}

///|
fn Scope::checked_binary_result(
  self : Scope,
  op : String,
  ty : ValueType,
  left : CheckedExpr,
  right : CheckedExpr,
) -> CheckedExpr {
  if ty is BoolType &&
    self.command_literal(left) is Some(Integer(a)) &&
    self.command_literal(right) is Some(Integer(b)) {
    match op {
      "i32.eq" => return bool_constant(a == b)
      "i32.ne" => return bool_constant(a != b)
      "i32.lt_s" => return bool_constant(a < b)
      "i32.gt_s" => return bool_constant(a > b)
      "i32.le_s" => return bool_constant(a <= b)
      "i32.ge_s" => return bool_constant(a >= b)
      "i32.lt_u" =>
        return bool_constant(a.reinterpret_as_uint() < b.reinterpret_as_uint())
      "i32.gt_u" =>
        return bool_constant(a.reinterpret_as_uint() > b.reinterpret_as_uint())
      "i32.le_u" =>
        return bool_constant(a.reinterpret_as_uint() <= b.reinterpret_as_uint())
      "i32.ge_u" =>
        return bool_constant(a.reinterpret_as_uint() >= b.reinterpret_as_uint())
      _ => ()
    }
  }
  strict_operation(ty, Plain(op), [left, right])
}

///|
fn trapping_numeric_op(op : String) -> Bool {
  match op {
    "i32.div_s"
    | "i32.div_u"
    | "i32.rem_s"
    | "i32.rem_u"
    | "i64.div_s"
    | "i64.div_u"
    | "i64.rem_s"
    | "i64.rem_u"
    | "i32.trunc_f32_s"
    | "i32.trunc_f32_u"
    | "i32.trunc_f64_s"
    | "i32.trunc_f64_u"
    | "i64.trunc_f32_s"
    | "i64.trunc_f32_u"
    | "i64.trunc_f64_s"
    | "i64.trunc_f64_u" => true
    _ => false
  }
}

///|
fn Scope::instruction_position(self : Scope, head : Form) -> (Int32, Int32)? {
  if self.registry.map_instructions &&
    self.registry.documents is Some(docs) &&
    head is Symbol(name) {
    for doc in docs {
      if doc.function_bodies.get(self.decl.name) is Some(origin) &&
        origin.heads.get(name) is Some(heads) &&
        heads.lookup(head) is Some(position) {
        return Some(position)
      }
    }
  }
  None
}

///|
fn Scope::mapped_instruction(self : Scope, head : Form, op : String) -> String {
  if (op == "unreachable" || trapping_numeric_op(op)) &&
    self.instruction_position(head) is Some((line, column)) {
    return "\{op} (;dx.trap \{line} \{column};)"
  }
  op
}

///|
fn Scope::check_binary(
  self : Scope,
  head : Form,
  name : String,
  op : String,
  input : ValueType,
  result : ValueType,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let (a, b) = self.binary_operands(head, name, args)
  let op = self.mapped_instruction(head, op)
  if !(a is List(_)) && !(b is List(_)) {
    let left = self.check(a)
    self.require_operand_type(head, 0, left.ty, input)
    let right = self.check(b)
    self.require_operand_type(head, 1, right.ty, input)
    return self.checked_binary_result(op, result, left, right)
  }
  let pending = [
    Finish(op, result, result, head, 0),
    Operand(b, input, head, 1),
    Operand(a, input, head, 0),
  ]
  let values : Array[CheckedExpr] = []
  while pending.pop() is Some(step) {
    match step {
      Operand(form, expected, parent, index) => {
        if form is List([Symbol(child) as token, .. children]) &&
          self.visible_binary_opcode(child) is Some((op, input, ty)) {
          let (left, right) = self.binary_operands(token, child, children)
          pending.push(
            Finish(
              self.mapped_instruction(token, op),
              ty,
              expected,
              parent,
              index,
            ),
          )
          pending.push(Operand(right, input, token, 1))
          pending.push(Operand(left, input, token, 0))
          // Check a nested result after checking both of its operands.
          continue
        }
        values.push(self.checked_operand(parent, index, form, expected))
      }
      Finish(op, ty, expected, parent, index) => {
        let right = values.pop().unwrap()
        let left = values.pop().unwrap()
        let value = self.checked_binary_result(op, ty, left, right)
        self.require_operand_type(parent, index, value.ty, expected)
        values.push(value)
      }
    }
  }
  values[0]
}

///|
fn Scope::short_circuit(
  self : Scope,
  head : Form,
  name : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let checked = []
  for index, arg in args {
    checked.push(self.checked_operand(head, index, arg, BoolType))
  }
  let conjunction = name == "and" || name == "bool/&&"
  guard checked.pop() is Some(last) else {
    return self.check(Boolean(conjunction))
  }
  let stop = self.check(Boolean(!conjunction))
  let mut result = if last.ty is Never(_) {
    { ..last, ty: Never(BoolType), }
  } else {
    last
  }
  while checked.pop() is Some(condition) {
    let next = result.as_result(BoolType)
    result = if conjunction {
      checked_if(condition, next, stop)
    } else {
      checked_if(condition, stop, next)
    }
  }
  result
}

///|
fn Scope::check_record_access(
  self : Scope,
  index : Int32,
  name : String,
) -> Unit raise CompileError {
  let type_name = match self.records.types[index].application {
    Some((owner, _)) => owner
    None => name
  }
  self.check_record_owner(type_name)
}

///|
fn Scope::check_record_owner(
  self : Scope,
  type_name : String,
) -> Unit raise CompileError {
  if self.outside_opaque_owner(type_name) {
    raise OpaqueRecord(type_name)
  }
}

///|
fn Scope::outside_opaque_owner(self : Scope, type_name : String) -> Bool {
  let privacy = self.registry.privacy
  privacy.outside_opaque_owner(
    privacy.function_owners.get(self.decl.name).unwrap_or(""),
    type_name,
  )
}

///|
fn PrivateFunctions::outside_opaque_owner(
  self : PrivateFunctions,
  declaring_owner : String,
  type_name : String,
) -> Bool {
  self.opaque_owners.get(type_name) is Some(owner) && declaring_owner != owner
}

///|
fn Scope::accessible_record(
  self : Scope,
  ty : ValueType,
) -> (Int32, String) raise CompileError {
  let receiver = match ty {
    Never(fallback) => fallback
    other => other
  }
  guard receiver is Record(index, name) else {
    raise ExpectedRecord(receiver.name())
  }
  self.check_record_access(index, name)
  (index, name)
}

///|
fn Scope::field_index(
  self : Scope,
  indices : Map[String, Int32],
  record : String,
  label : String,
  anchor : Form,
  writable? : Set[String],
  entries? : ArrayView[Form],
) -> Int32 raise CompileError {
  guard indices.get(label) is Some(field) else {
    if self.field_location(anchor, record) is Some((doc, line, column, display)) {
      raise UnknownFieldAt(
        doc,
        line,
        column,
        display,
        label,
        field_suggestion(label, indices, writable, entries),
      )
    }
    raise UnknownField(record, label)
  }
  field
}

///|
fn Scope::immutable_field(
  self : Scope,
  token : Form,
  record : String,
  label : String,
) -> CompileError {
  match self.field_location(token, record) {
    Some((doc, line, column, display)) =>
      ImmutableFieldAt(doc, line, column, display, label)
    None => ImmutableField(record, label)
  }
}

///|
fn Scope::field_access(
  self : Scope,
  obj : CheckedExpr,
  field_form : Form,
  value : Form?,
  stack : Array[CheckContinuation],
) -> CheckStep raise CompileError {
  let (index, name) = self.accessible_record(obj.ty)
  let record = self.records.types[index]
  guard field_form is Symbol(label) else { raise InvalidRecord }
  let field = self.field_index(
    record.field_indices,
    name,
    label,
    field_form,
    writable?=if value is Some(_) { Some(record.mutable_fields) } else { None },
  )
  let ty = record.fields[field].1
  self.registry.observe_field(field_form, record, field)
  match value {
    None => {
      if self.registry.command_targets is Some(_) &&
        self.project_record_field(obj, index, field) is Some(item) {
        return Done(record.stored_value(field, item))
      }
      Done(strict_operation(ty, record.read_field(index, field), [obj]))
    }
    Some(form) => {
      guard record.mutable_fields.contains(label) else {
        raise self.immutable_field(field_form, name, label)
      }
      stack.push(FieldValue(obj, "struct.set $r\{index} \{field}", ty))
      Expression(form, Some(ty))
    }
  }
}

///|
/// Use to compile parsed forms without supplying user modules.
/// Emit WAT for an expression or a sequence of mutually visible function declarations.
pub fn compile_wat(forms : Array[Form]) -> String raise CompileError {
  compile_wat_with_modules(forms, {})
}

///|
/// Use to compile against an in-memory collection of modules.
/// Look up imported sources by name and raise `UnknownModule` for a missing entry.
pub fn compile_wat_with_modules(
  forms : Array[Form],
  modules : Map[String, String],
) -> String raise CompileError {
  compile_wat_with_loader(forms, name => {
    guard modules.get(name) is Some(source) else { raise UnknownModule(name) }
    source
  })
}

///|
/// Use to compile parsed forms with lazy import resolution.
/// Load reachable user modules on demand and give embedded standard modules precedence.
pub fn compile_wat_with_loader(
  forms : Array[Form],
  load : (String) -> String raise CompileError,
  command~ : Bool = false,
) -> String raise CompileError {
  compile_with_sources(forms, load, command, None, emit_wat=true)
}

///|
/// Use to check or compile source text with location information.
/// Resolve imports through the loader and preserve source positions for name and call arity errors.
/// The entry module uses the empty name.
/// Imported modules use their logical import path.
/// Set emit_wat=false to validate every body and declaration and return an empty string.
/// With prefer_binary, a supported library or unmapped command delivers its complete bytes to the callback and returns an empty string.
/// Other modules return the normal WAT.
/// Checks without emission never call the callback.
/// A test_case callback includes entry-file tests.
/// It receives the name, Wasm export, one-based line and column and original expression.
/// When emitting a command, command_body receives each emitted user function's defined-body ordinal, logical module name and UTF-16 body offset within that module.
pub fn compile_source_with_loader(
  source : String,
  load : (String) -> String raise CompileError,
  resolve_import? : (String, String, Bool) -> String raise CompileError,
  command~ : Bool = false,
  emit_wat~ : Bool = true,
  prefer_binary? : (Bytes) -> Unit,
  test_case? : (String, String, Int32, Int32, String) -> Unit,
  command_body? : (Int32, String, Int32) -> Unit,
  session? : CompileSession,
  check_namespace~ : String = "",
  type_at? : (Int32, Int32, (String) -> Unit),
  definition_at? : (Int32, Int32, (String, Int32, Int32) -> Unit),
) -> String raise CompileError {
  let documents = []
  let pass = session.map(CompileSession::begin_parse)
  // Only a check on a registered, source-backed namespace uses member names.
  // Read the live entry buffer even when its source is embedded.
  let owner = if !emit_wat &&
    standard_source(check_namespace) is Some(text) &&
    text != "" {
    check_namespace
  } else {
    ""
  }
  let forms = read_module_source(
    owner,
    source,
    Some(documents),
    map_instructions=command && command_body is Some(_),
    pass?,
  )
  let type_query = match type_at {
    Some((line, column, _)) =>
      documents[0].type_probe(forms, line, column, owner)
    None => None
  }
  // Both callbacks can be requested in one check at independent positions.
  let probe = match definition_at {
    Some((line, column, _)) if documents[0].type_probe(
        forms, line, column, owner,
      )
      is Some(target) => {
      let query = type_query.unwrap_or(target)
      query.definition_token = Some(target.token)
      Some(query)
    }
    _ => type_query
  }
  let output = compile_with_sources(
    forms,
    load,
    command,
    Some(documents),
    resolve_import?,
    emit_wat~,
    prefer_binary?,
    test_case?,
    command_body?,
    session?,
    pass?,
    probe?,
    entry_owner=owner,
  )
  if type_at is Some((_, _, report)) &&
    type_query is Some(query) &&
    query.answer is Some(answer) {
    report(answer)
  }
  if definition_at is Some((_, _, report)) && probe is Some(query) {
    query.report_definition(documents, report)
  }
  output
}

///|
fn compile_with_sources(
  forms : Array[Form],
  load : (String) -> String raise CompileError,
  resolve_import? : (String, String, Bool) -> String raise CompileError,
  command : Bool,
  documents : Array[SourceDocument]?,
  emit_wat~ : Bool,
  prefer_binary? : (Bytes) -> Unit,
  test_case? : (String, String, Int32, Int32, String) -> Unit,
  command_body? : (Int32, String, Int32) -> Unit,
  session? : CompileSession,
  pass? : ParsePass,
  probe? : TypeProbe,
  entry_owner~ : String = "",
) -> String raise CompileError {
  let privacy = PrivateFunctions::{
    annotation_query: match probe {
      Some(query) if query.definition_token is Some(Symbol(_)) => Some(query)
      _ => None
    },
    nominal_identities: Map([]),
    child_scopes: Map([]),
    inherited_items: Map([]),
    inherited_objects: [],
    derive_sources: Map([]),
    derivations: [],
    documents,
    has_std_option: false,
    has_std_result: false,
    has_std_pair: false,
    opaque_owners: Map([]),
    imports_by_owner: Map([]),
    function_owners: Map([]),
    private_traits: Map([]),
    private_type_keys: Set([]),
    source_forms: [],
    projections: [],
    signature_types: [],
    alias_sources: Map([]),
    package_elements: Set([]),
    package_memories: Set([]),
    package_data: Set([]),
    package_tags: Set([]),
    package_tables: Set([]),
    package_globals: Set([]),
    unbound: Set([]),
    scopes: Map([]),
    original: Map([]),
  }
  let forms = test_forms(
    forms,
    documents,
    keep=!emit_wat || test_case is Some(_),
    report?=test_case,
  )
  let (module_name, explicit_exports, forms) = extract_module_options(forms)
  let map_instructions = command && command_body is Some(_)
  let forms = resolve_imports(
    forms,
    entry_owner,
    load,
    privacy,
    documents,
    map_instructions~,
    pass?,
    resolve_import?,
  )
  // A manifest can rebind an import to an already loaded module without changing any source text or the order of documents.
  // Include resolved edges in the entry snapshot, leaving parsed documents and labels intact.
  if session is Some(_) && resolve_import is Some(_) && documents is Some(docs) {
    docs[0] = {
      ..docs[0],
      cache_name: @json.to_json(privacy.imports_by_owner).stringify(),
    }
  }
  privacy.bind_inherited_methods(forms)
  let forms = if forms.any(is_inferred_helper) {
    infer_private_results(forms, privacy, documents, probe, session)
  } else {
    forms
  }
  let records = TypeEnv::collect(forms, privacy)
  let (
    registry,
    imports,
    import_fields,
    adapters,
    first_definition,
    symbolic_types,
  ) = collect_functions(
    forms, records, privacy, documents, probe, command, map_instructions,
  )
  let bodies = Array::make(adapters.length(), "")
  // Table initializers can see imported globals and forward function declarations.
  let first_initializer_target = registry.functions.length()
  let local_tables = StringBuilder()
  registry.emit_local_tables(local_tables, records)
  let first_global = registry.globals.length()
  let globals = collect_globals(forms, registry, records)
  let segments = StringBuilder()
  emit_elements(segments, forms, registry, records)
  let main = if registry.indices.get(("main", [])) is Some(index) &&
    !registry.imported.contains("main") &&
    registry.functions[index].params.is_empty() &&
    registry.functions[index].result == UnitType {
    Some(index)
  } else {
    None
  }
  // A source check has no build mode.
  // Use the command export policy for a script so explicitly exporting a public helper also passes dx check.
  let explicit_exports = explicit_exports ||
    command ||
    (!emit_wat && main is Some(_))
  let (exports, start) = module_entry_points(
    forms, registry, records, explicit_exports,
  )
  if test_case is Some(_) {
    for (label, _) in exports {
      if label.has_prefix("dx.failure:") {
        raise DuplicateExport(label)
      }
    }
  }
  let command_entry = if command {
    guard main is Some(index) && start != Some(index) else {
      raise InvalidCommandMain
    }
    for (label, _) in exports {
      if label == "_start" || label == "" {
        raise DuplicateExport(label)
      }
    }
    Some(index)
  } else {
    None
  }
  // Body checking shares specialization and type state.
  // Address-taking requests are provisional until the command walk sees a live use.
  let body_registry = if command {
    {
      ..registry,
      command_targets: Some(Set([])),
      host_entries: Set([]),
      referenced_functions: Set([]),
      values_references: Set([]),
    }
  } else {
    registry
  }
  // Rigid variables check each generic body once.
  // Keep symbolic layouts out of the module.
  if symbolic_types is Some(abstract_types) {
    // Trait collection also populates inferred bounds on shared templates.
    // Reuse the body pass and its cycle check together: their dependency edges have no consumers after reject_growing_cycles.
    let reusable = match (session, documents) {
      (Some(cache), Some(docs)) => generic_checks_cover(cache, docs)
      _ => false
    }
    // Only the entry document can contain the selected source token.
    // Replay its symbolic bodies for queries even on a cache hit.
    // The cached whole-graph check already covers imported bodies and cycles.
    if !reusable || probe is Some(_) {
      // Checking a body may intern a local lambda template.
      for template in registry.templates.values().to_array() {
        let name = template.name
        // Inline namespaces also belong to the entry document.
        if reusable &&
          documents is Some(docs) &&
          !docs[0].function_bodies.contains(name) {
          continue
        }
        if !template.type_params.is_empty() {
          let decl = template.instantiate(
            template.symbolic_parameters(abstract_types),
            abstract_types,
          )
          registry.observe_declaration(decl)
          let scope = function_scope(decl, abstract_types, body_registry, true)
          ignore(scope.check_callable_body(decl.params, decl.body))
        }
      }
    }
    if !reusable {
      reject_growing_cycles(registry.edges, registry.growing) catch {
        ExpandingType(name) =>
          raise ExpandingType(privacy.original.get(name).unwrap_or(name))
        err => raise err
      }
      if session is Some(cache) && documents is Some(docs) {
        @generic_store.remember(
          cache.store,
          docs.map(doc => (doc.cache_name, doc.generic_check_source())),
        )
      }
    }
  }
  records.check_derived_fields(privacy)
  // Check bounds on references specialized by initializers.
  for i in first_initializer_target..<registry.functions.length() {
    let decl = registry.functions[i]
    let template = registry.templates[decl.name]
    for param, bounds in template.bounds {
      for owner in bounds {
        if records.missing_impl(owner, decl.bindings[param], None) is Some(path) {
          let (required, actual) = path[0]
          raise MissingImpl(required, actual)
        }
      }
    }
    records.require_equalities(
      template.equalities,
      decl.bindings,
      template.keyword,
    )
  }
  // No body results or indices cross checks.
  // Rebuild the declarations and initializers, then revisit only edited bodies if each one preserves its contribution to the specialization queue.
  let checking = !emit_wat &&
    !command &&
    probe is None &&
    test_case is None &&
    session is Some(_)
  let edits = match (checking, session, documents) {
    (true, Some(cache), Some(docs)) =>
      cache.checked.bind(previous => previous.edits(docs))
    _ => None
  }
  let tracked : Set[String] = Set([])
  if checking && edits is None && documents is Some(docs) {
    for doc in docs {
      for name in doc.function_bodies.keys() {
        tracked.insert(name)
      }
    }
  }
  let additions = Map([])
  let native_targets = []
  let candidates = Map([])
  let deferred : Array[(CheckedExpr, Array[ValueType])] = []
  let prune = registry.command_targets is Some(_)
  let mut binary = prefer_binary is Some(_) &&
    emit_wat &&
    !map_instructions &&
    (!command || exports.is_empty()) &&
    test_case is None &&
    probe is None &&
    module_name is None &&
    first_definition == 0 &&
    start is None &&
    symbolic_types is None &&
    scalar_module_candidate(forms, registry)
  fn queue_body(
    i : Int32,
    body : CheckedExpr,
    locals : Array[ValueType],
    live : CommandReachability?,
  ) -> Unit {
    let result = registry.functions[i].result
    let pair = records.abi_results(privacy, result, enum_refs=true)
    if result == UnitType || pair is Some(_) {
      candidates[i] = (body, locals, pair)
      bodies.push("")
    } else {
      bodies.push(body.function_body(records, locals, live, i))
    }
  }
  let test_helpers = Map([])
  for i = first_definition; i < registry.functions.length(); i = i + 1 {
    body_registry.has_known_failure = false
    body_registry.emitting = Some(i)
    let decl = registry.functions[i]
    if edits is Some(names) && !names.contains(decl.name) {
      continue
    }
    let before = registry.functions.length()
    let scope = function_scope(decl, records, body_registry, false)
    let body = scope.check_callable_body(decl.params, decl.body)
    if !emit_wat {
      if checking &&
        i < first_initializer_target &&
        documents is Some(docs) &&
        (edits is Some(_) || tracked.contains(decl.name)) {
        let added = registry.specializations_since(before, records)
        if edits is None {
          additions[decl.name] = added
        } else if edits is Some(expected) &&
          expected[decl.name] != added &&
          session is Some(cache) {
          // A changed specialization needs the original queue and parent order.
          // Retry once against the same input without calling the loader again.
          cache.checked = None
          let parsed = cache.parsed
          return compile_source_with_loader(
            docs[0].source,
            name => parsed[name].0.source,
            resolve_import?,
            emit_wat=false,
            session=cache,
            check_namespace=entry_owner,
          )
        }
      }
      continue
    }
    let emitted = if test_case is Some(_) && decl.name.has_prefix("[]test:") {
      scope.capture_test_equality(body, test_helpers)
    } else {
      body
    }
    if prune {
      deferred.push(
        (body_registry.trim_command_exits(emitted), scope.extra_locals),
      )
    } else if binary && scalar_body_candidate(decl, emitted, scope.extra_locals) {
      deferred.push((emitted, scope.extra_locals))
    } else {
      // Reject unsupported roots early.
      // The encoder checks nested operands.
      if binary {
        binary = false
        for index, previous in deferred {
          queue_body(index, previous.0, previous.1, None)
        }
        deferred.clear()
      }
      queue_body(i, emitted, scope.extra_locals, None)
    }
  }
  if !emit_wat {
    emit_data(StringBuilder(), forms, registry, render_bytes=false)
    if checking &&
      edits is None &&
      session is Some(cache) &&
      documents is Some(docs) {
      cache.checked = Some({
        sources: docs.map(doc => (doc.cache_name, doc.generic_check_source())),
        additions,
      })
    }
    if probe is Some(query) {
      query.observe_member_declaration(forms, records, registry)
    }
    return ""
  }
  if binary && !command && prefer_binary is Some(report) {
    if encode_scalar_module(
        registry, records, deferred, explicit_exports, exports,
      )
      is Some(bytes) {
      report(bytes)
      return ""
    }
    for index, previous in deferred {
      queue_body(index, previous.0, previous.1, None)
    }
  }
  // Active data offsets can root local globals before layout is fixed.
  let data = if prune && !globals.is_empty() {
    let out = StringBuilder()
    emit_data(out, forms, registry)
    Some(out.to_string())
  } else {
    None
  }
  let live = if prune && command_entry is Some(entry) {
    let live = registry.command_reachability(
      entry, start, exports, adapters, deferred, records,
    )
    if binary &&
      prefer_binary is Some(report) &&
      encode_scalar_module(
        registry,
        records,
        deferred,
        true,
        exports,
        command=(live, entry),
      )
      is Some(bytes) {
      report(bytes)
      return ""
    }
    for offset, (body, locals) in deferred {
      let i = first_definition + offset
      if live.slots.contains(i) {
        queue_body(i, body, locals, Some(live))
      } else {
        bodies.push("")
      }
    }
    Some(live)
  } else {
    None
  }
  let emitted_imports = live
    .map(layout => layout.import_count)
    .unwrap_or(imports.length())
  for offset, index in adapters {
    if live is Some(layout) && !layout.slots.contains(imports.length() + offset) {
      continue
    }
    let body = StringBuilder()
    for slot in 0..<registry.functions[index].params.length() {
      body.write_string(" local.get \{slot}")
    }
    body.write_string(" call \{emitted_index(live, index)} i32.eqz i32.eqz)")
    bodies[offset] = body.to_string()
  }
  // A single-result import may return an actual pair object.
  // Its native two-result entry must call the provider once and project both fields.
  for i in 0..<imports.length() {
    let decl = registry.functions[i]
    if live is Some(layout) && !layout.slots.contains(i) {
      continue
    }
    if imports[i].results is None &&
      records.abi_results(privacy, decl.result, enum_refs=true) is Some(layout) {
      let operands = []
      for slot, param in decl.params {
        operands.push({ ty: param.1, op: LocalGet(slot), operands: [], })
      }
      candidates[i] = (
        strict_operation(
          decl.result,
          Plain("call \{emitted_index(live, i)}"),
          operands,
        ),
        [],
        Some(layout),
      )
    }
  }
  // Native tail calls require identical result vectors throughout the chain.
  // Ordinary pair callers retain the object identity of the source result.
  for index in registry.values_references {
    native_targets.push(index)
  }
  let native_entries = StringBuilder()
  let native_origins : Array[Int32?] = []
  while native_targets.pop() is Some(index) {
    guard candidates.get(index) is Some((body, locals, layout)) else {
      continue
    }
    candidates.remove(index)
    let params = registry.functions[index].params
    let results = native_results(layout)
    let signature = if registry.values_references.contains(index) &&
      (
        registry.functions[index].needs_host_entry() ||
        results.contains(BoolType)
      ) {
      registry.values_signature(params.map(p => p.1), results)
    } else {
      None
    }
    if signature is Some(_) && registry.functions[index].needs_host_entry() {
      native_origins.push(None)
      registry.functions[index].emit_host_entry(
        native_entries,
        registry.host_values_target(index),
        "$values\{index}",
        results,
        signature~,
      )
    }
    native_origins.push(Some(index))
    native_entries.write_string(" (func $values\{index}")
    if signature is Some(sig) && !registry.functions[index].needs_host_entry() {
      native_entries.write_string(" (type \{sig})")
    }
    let entry = StringBuilder()
    for i, param in params {
      native_entries.write_string(" (param \{param.1.wat()})")
      entry.write_string(" local.get \{i}")
    }
    if layout is Some(values) {
      write_result_types(native_entries, values.types)
    }
    let local_layout = live.bind(kept => kept.locals.get(index))
    emit_locals(native_entries, locals, local_layout)
    if layout is Some(values) &&
      index >= imports.length() &&
      registry.native_result_steps(
        records,
        body,
        values,
        command=live is Some(_),
      )
      is Some(steps) {
      for step in steps {
        match step {
          Evaluate(expr, tail~) => {
            native_entries.write_char(' ')
            expr.emit(
              native_entries,
              records,
              tail~,
              live~,
              layout=local_layout,
              native_targets=if tail { Some(native_targets) } else { None },
              pair_entry=tail,
            )
          }
          OpenIf(hint) => {
            if hint is Some(likely) {
              native_entries.write_string(branch_hint(likely))
            }
            native_entries.write_string(" (if")
            write_result_types(native_entries, values.types)
            native_entries.write_string(" (then")
          }
          Otherwise => native_entries.write_string(") (else")
          EndIf => native_entries.write_string("))")
        }
      }
      native_entries.write_char(')')
      bodies[index - imports.length()] = body.function_body(
        records, locals, live, index,
      )
      continue
    }
    if layout is Some(values) {
      for j, heap in values.heaps {
        native_entries.write_string(" (local $pair\{j} (ref $r\{heap}))")
      }
      native_entries.write_string(
        " (local.set $pair0 (block $valuesDone (result (ref $r\{values.heaps[0]})) ",
      )
    } else {
      native_entries.write_string(" (drop ")
    }
    body.emit(
      native_entries,
      records,
      tail=true,
      live~,
      layout=local_layout,
      native_targets=Some(native_targets),
      pair_entry=layout is Some(_),
    )
    if layout is Some(values) {
      native_entries.write_string("))")
      for j, heap in values.heaps {
        if j > 0 {
          native_entries.write_string(" local.set $pair\{j}")
        }
        native_entries.write_string(
          " local.get $pair\{j} struct.get $r\{heap} 0 local.get $pair\{j} struct.get $r\{heap} 1",
        )
      }
      native_entries.write_char(')')
      if index >= imports.length() {
        bodies[index - imports.length()] = body.function_body(
          records, locals, live, index,
        )
      }
    } else {
      native_entries.write_string("))")
      entry.write_string(" call $values\{index} i32.const 0)")
      bodies[index - registry.imported.length()] = entry.to_string()
    }
  }
  for index, procedure in candidates {
    if index < imports.length() {
      continue
    }
    let (body, locals, _) = procedure
    bodies[index - registry.imported.length()] = body.function_body(
      records, locals, live, index,
    )
  }
  // An exported function can escape as a callback even when its own source never takes ref/func.
  // Give its definition the same type as a typed use.
  for index, decl in registry.functions {
    // Void and multi-result imports have a different Wasm result vector.
    if index < imports.length() &&
      (decl.result == UnitType || imports[index].results is Some(_)) {
      continue
    }
    if decl.callback_type(records) is Some(sig) {
      registry.native_target_types[index] = sig
    }
  }
  let header = StringBuilder()
  header.write_string("(module")
  if module_name is Some(name) {
    header.write_string(" $\"")
    write_wasm_name(header, name)
    header.write_char('"')
  }
  // Commands defer heap declarations until all type uses are available.
  let module_text = if live is Some(_) {
    StringBuilder()
  } else {
    records.emit(header, None)
    header
  }
  records.emit_closure_environments(module_text, live)
  if live is None {
    registry.emit_values_signatures(module_text, None)
  }
  emit_host_imports(module_text, forms, imports, import_fields, registry, live)
  for memory in registry.memory.entries {
    if memory.host is None {
      memory.emit(module_text)
    }
  }
  module_text.write_string(local_tables.to_string())
  module_text.write_string(registry.tags.wat)
  for i, declaration in globals {
    if live is Some(kept) &&
      !kept.globals.contains("$global\{first_global + i}") {
      continue
    }
    module_text.write_string(declaration)
  }
  // A later function can take a typed reference to an earlier definition.
  if command_entry is Some(_) &&
    command_body is Some(report) &&
    documents is Some(docs) {
    let origins : Map[String, (String, SourceFunction)] = Map([])
    for doc in docs {
      for name, origin in doc.function_bodies {
        origins[name] = (doc.name, origin)
      }
    }
    for offset in 0..<bodies.length() {
      if live is Some(kept) &&
        !kept.slots.contains(registry.imported.length() + offset) {
        continue
      }
      let decl = registry.functions[registry.imported.length() + offset]
      if origins.get(decl.name) is Some((owner, origin)) {
        report(
          emitted_index(live, registry.imported.length() + offset) -
          emitted_imports,
          owner,
          origin.start,
        )
      }
    }
    // Native entries can contain a second lowering of the same source body.
    let mut ordinal = match live {
      Some(layout) => layout.slots.length() - emitted_imports
      None => bodies.length()
    }
    for entry in native_origins {
      if entry is Some(index) &&
        index >= imports.length() &&
        origins.get(registry.functions[index].name) is Some((owner, origin)) {
        report(ordinal, owner, origin.start)
      }
      ordinal += 1
    }
    for i, lambda in records.lambdas {
      if live is Some(kept) && !kept.lambda_locals.contains(i) {
        continue
      }
      if lambda.source is Some((name, head)) &&
        origins.get(name) is Some((owner, origin)) {
        for (token, start) in origin.lambdas {
          if physical_equal(head, token) {
            report(ordinal, owner, start)
            break
          }
        }
      }
      ordinal += 1
    }
  }
  for offset, body in bodies {
    let i = registry.imported.length() + offset
    if live is Some(layout) && !layout.slots.contains(i) {
      continue
    }
    let decl = registry.functions[i]
    let implicit = registry.implicit_export(
      i, first_definition, explicit_exports,
    )
    // Keep the original export order even when the entry is defined later.
    let wrapped = implicit && decl.needs_host_entry()
    if wrapped {
      module_text.write_string(" (export \"")
      write_wasm_name(module_text, decl.name)
      module_text.write_string("\" (func \{registry.host_target(i)}))")
    }
    module_text.write_string(" (func")
    if registry.command_targets is Some(targets) && targets.contains(i) {
      module_text.write_string(" $target\{i}")
    }
    if implicit && !wrapped {
      module_text.write_string(" (export \"")
      write_wasm_name(module_text, decl.name)
      module_text.write_string("\")")
    }
    if registry.native_target_types.get(i) is Some(sig) {
      module_text.write_string(" (type $native\{sig})")
    }
    for param in decl.params {
      module_text.write_string(" (param \{param.1.wat()})")
    }
    module_text.write_string(" (result \{decl.result.wat()})")
    module_text.write_string(body)
  }
  for (label, target) in exports {
    module_text.write_string(" (export \"")
    write_wasm_name(module_text, label)
    match target {
      FunctionIndex(index) =>
        module_text.write_string(
          "\" (func \{registry.host_target(index, live~)}))",
        )
      NativeValues(name) => module_text.write_string("\" (func \{name}))")
      TableIndex(index) => module_text.write_string("\" (table \{index}))")
      TagIndex(index) => module_text.write_string("\" (tag \{index}))")
      MemoryIndex(index) => module_text.write_string("\" (memory \{index}))")
      GlobalTarget(index) => module_text.write_string("\" (global \{index}))")
    }
  }
  module_text.write_string(segments.to_string())
  if !registry.referenced_functions.is_empty() ||
    !registry.values_references.is_empty() {
    module_text.write_string(" (elem declare func")
    for index in 0..<registry.functions.length() {
      if registry.values_references.contains(index) {
        module_text.write_string(" \{registry.host_values_target(index)}")
      }
      if registry.referenced_functions.contains(index) {
        module_text.write_string(" \{registry.host_target(index, live~)}")
      }
    }
    module_text.write_char(')')
  }
  // Keep all source bodies before the synthetic lambda adapters, text helpers and command wrapper so their ordinals need no helper counts.
  if command_entry is Some(_) {
    module_text.write_string(native_entries.to_string())
  }
  records.emit_lambda_functions(module_text, live)
  if data is Some(wat) {
    module_text.write_string(wat)
  } else {
    emit_data(module_text, forms, registry)
  }
  records.emit_byte_segments(module_text)
  records.emit_text_helpers(module_text)
  records.emit_initializer(
    module_text,
    start.map(i => emitted_index(live, i)),
    emitted_imports,
    live,
  )
  if command_entry is Some(index) {
    module_text.write_string(
      " (func (export \"_start\") (drop (call \{emitted_index(live, index)})))",
    )
  }
  if command_entry is None {
    module_text.write_string(native_entries.to_string())
  }
  for index in registry.host_entries {
    if live is Some(layout) && !layout.slots.contains(index) {
      continue
    }
    let decl = registry.functions[index]
    let (results, signature) = if index < imports.length() &&
      imports[index].values_signature is Some(name) {
      (native_results(imports[index].results), Some(name))
    } else {
      (
        [decl.result],
        registry.native_target_types.get(index).map(sig => "$native\{sig}"),
      )
    }
    decl.emit_host_entry(
      module_text,
      "$host\{index}",
      emitted_index(live, index).to_string(),
      results,
      signature~,
      normalizer=registry.multi_result_imports
        .get(index)
        .bind(pair => registry.pair_normalizer(pair)),
    )
  }
  registry.emit_pair_normalizers(module_text)
  emit_test_helpers(module_text, test_helpers)
  if probe is Some(query) {
    query.observe_member_declaration(forms, records, registry)
  }
  if live is Some(_) {
    let body = module_text.to_string()
    let symbols = command_symbols(body)
    let signatures = StringBuilder()
    registry.emit_values_signatures(signatures, Some(symbols))
    let values = signatures.to_string()
    for id in command_symbols(values) {
      symbols.insert(id)
    }
    records.emit(header, Some(symbols))
    header.write_string(values)
    header.write_string(body)
  }
  header.write_char(')')
  header.to_string()
}

///|
// cont.new and nullability conversions preserve the signature.
// Pass only this evidence into the operand, keeping its branch inference independent.
fn Scope::check_native_operand(
  self : Scope,
  form : Form,
  hint : ValueType?,
  shared : ArmContext?,
) -> CheckedExpr raise CompileError {
  if hint is None && shared is Some({ native: Some(hints), .. }) {
    let context = ArmContext::new(None, None, native=Some(hints))
    return self.run_check(self.check_expression(form, shared=Some(context)))
  }
  self.check_flow(form, hint~)
}

///|
fn Scope::native_reference(
  self : Scope,
  kind : String,
  args : ArrayView[Form],
  hint : ValueType?,
  partial~ : NativeHints? = None,
) -> CheckedExpr raise CompileError {
  guard args is [target] else { raise WrongArity(kind, 1) }
  guard target is Symbol(name) else { raise UnknownExpression }
  guard self.visible_call_name(name) is Some(resolved) else {
    raise MissingImport(name)
  }
  let key = self.function_key(resolved)
  let values = kind == "ref/values"
  let declaration = self.registry.templates.get(key)
  if self.registry.probe is Some(_) && declaration is Some(template) {
    self.observe_reference(
      target,
      name,
      function=template.keyword,
      explicit=true,
    )
  }
  if declaration is Some(template) && !template.type_params.is_empty() {
    let signature = if hint is Some(ty) &&
      ty.table_signature() is Some(NativeRef(sig, _)) {
      Some(NativeHints::{
        parts: self.records.native_signatures[sig].map(t => Some(t)),
        slots: [],
      })
    } else {
      partial
    }
    if signature is Some(hints) {
      let bindings = self.reference_bindings(template, hints, values)
      let types = self.function_type_arguments(template, bindings, target)
      return self.specialized_reference(target, template, types, values~)
    }
  }
  if values {
    return self.values_entry(target, key, None)
  }
  self.resolved_reference(target, key, self.registry.element_target(key), hint)
}

///|
fn Scope::specialized_reference(
  self : Scope,
  target : Form,
  template : FunctionTemplate,
  types : Array[ValueType],
  values~ : Bool,
) -> CheckedExpr raise CompileError {
  if values {
    return self.values_entry(target, template.name, Some(types))
  }
  if self.checking_template {
    let decl = template.instantiate(types, self.records)
    let parts = decl.params.map(p => p.1)
    parts.push(decl.result)
    let ty = self.records.native_type(parts)
    self.registry.observe_type(target, ty)
    return { ty, op: Plain(""), operands: [], }
  }
  let index = self.registry.specialize(template, types, self.records)
  self.resolved_reference(target, template.name, index, None)
}

///|
fn Scope::resolved_reference(
  self : Scope,
  target : Form,
  key : String,
  index : Int32,
  hint : ValueType?,
) -> CheckedExpr raise CompileError {
  if !self.checking_template {
    self.registry.referenced_functions.insert(index)
  }
  let decl = if self.checking_template {
    self.registry.templates[key].instantiate([], self.records)
  } else {
    self.registry.functions[index]
  }
  let ty = self.registry.function_reference_type(
    decl,
    self.records,
    index,
    hint,
    self.checking_template,
  )
  self.registry.observe_type(target, ty)
  let entry = if self.checking_template {
    ""
  } else {
    self.registry.host_target(index)
  }
  { ty, op: FunctionReference(index, entry), operands: [], }
}

///|
fn FunctionRegistry::function_reference_type(
  self : FunctionRegistry,
  target : Function,
  records : TypeEnv,
  index : Int32,
  hint : ValueType?,
  symbolic : Bool,
) -> ValueType {
  let parts = target.params.map(p => p.1)
  parts.push(target.result)
  let representable = !self.imported.contains(target.name) ||
    (target.result != UnitType && !self.multi_result_imports.contains(index))
  let ty = if representable && !(hint is Some(FuncRef | NonNullFuncRef)) {
    records.native_type(parts)
  } else {
    NonNullFuncRef
  }
  if !symbolic && ty is NativeRef(sig, _) {
    self.native_target_types[index] = sig
  }
  ty
}

///|
fn collect_functions(
  forms : Array[Form],
  records : TypeEnv,
  privacy : PrivateFunctions,
  documents : Array[SourceDocument]?,
  probe : TypeProbe?,
  command : Bool,
  map_instructions : Bool,
  symbolic~ : Bool = false,
) -> (
  FunctionRegistry,
  Array[HostFunctionImport],
  Map[Int32, String],
  Array[Int32],
  Int32,
  TypeEnv?,
) raise CompileError {
  let import_fields : Map[Int32, String] = Map([])
  let registry = FunctionRegistry::{
    documents,
    probe,
    emitting: None,
    map_instructions,
    waiting_for: None,
    specialization_parents: Map([]),
    values_references: Set([]),
    referenced_functions: Set([]),
    command_globals: if command {
      Some({ owner: None, roots: [], reads: Map([]), callbacks: Map([]), })
    } else {
      None
    },
    has_known_failure: false,
    command_targets: if command {
      Some(Set([]))
    } else {
      None
    },
    host_entries: Set([]),
    native_target_types: Map([]),
    tags: collect_tags(forms, privacy.package_tags, records, import_fields),
    tables: collect_tables(
      forms,
      privacy.package_tables,
      records,
      import_fields,
    ),
    memory: collect_memory(forms, privacy, import_fields),
    data_indices: Map([]),
    globals: Map([]),
    multi_result_imports: Map([]),
    pair_normalizers: Map([]),
    values_signatures: Map([]),
    imported: Set([]),
    privacy,
    functions: [],
    indices: Map([]),
    templates: Map([]),
    edges: Map([]),
    growing: [],
  }
  collect_data_names(forms, registry)
  collect_global_imports(forms, registry, records, import_fields)
  let imports = collect_host_functions(forms, records, registry)
  let adapters = registry.boolean_import_adapters()
  let first_definition = registry.functions.length()
  let pending = []
  match forms {
    [] => ()
    [first, ..] if is_module_declaration(first) =>
      for form in forms {
        if is_non_function_declaration(form) {
          continue
        }
        let template = function_template(form, privacy, records, documents)
        if registry.templates.contains(template.name) {
          raise DuplicateName(template.name)
        }
        registry.templates[template.name] = template
        if template.result.first_type_hole() is Some(hole) {
          if !(template.keyword is Symbol("fn/private")) {
            raise unknown_type_at_token(documents, hole, "_")
          }
        } else if template.type_params.is_empty() {
          pending.push(template)
        }
      }
    [expr] =>
      registry.functions.push({
        name: "main",
        bindings: Map([]),
        params: [],
        result: I32,
        body: expr,
      })
    _ => raise ExpectedOneExpression
  }
  // A concrete projection needs its implementation before the first signature is instantiated.
  // Collect all target templates first.
  // The symbolic pass also infers bounds on derived implementations.
  // Populate those before the concrete environment copies the bounds.
  // A parameterized impl can have only associated types and no functions.
  // Check parent rules there too, keeping open types out of emitted layouts.
  let symbolic_types = if !symbolic &&
    (
      registry.templates.values().any(t => !t.type_params.is_empty()) ||
      privacy.projections.any(site => site.enclosing_trait is Some(_)) ||
      forms.any(form => {
        form is List([Symbol("impl"), _, List(_), Keyword("params"), ..])
      })
    ) {
    let env = TypeEnv::collect(forms, privacy)
    env.collect_traits(forms, registry, symbolic=true)
    Some(env)
  } else {
    None
  }
  records.collect_traits(
    forms,
    registry,
    symbolic~,
    check_families=symbolic_types is None,
  )
  for template in pending {
    ignore(registry.specialize(template, [], records))
  }
  (registry, imports, import_fields, adapters, first_definition, symbolic_types)
}

///|
fn ValueType::write_block_result(self : ValueType, out : StringBuilder) -> Unit {
  match self {
    ResultVector(types) => write_result_types(out, types)
    _ => out.write_string(" (result " + self.wat() + ")")
  }
}
