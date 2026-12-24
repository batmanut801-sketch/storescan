const fs = require('fs');
const nodePath = require('path');
const crypto = require('crypto');

// Only packages that forward dataSet to RNW; consumers such as react-native-gifted-charts must never be included.
const DATA_SET_FORWARDERS = new Set([
  'react-native',
  'react-native-web',
  'expo-image',
  '@expo/vector-icons',
  'react-native-safe-area-context',
  'react-native-reanimated',
  'expo-linear-gradient',
  'expo-router',
  'react-native-gesture-handler',
  'react-native-svg',
  'expo-blur',
  'react-native-screens',
  '@react-navigation/elements',
  '@react-navigation/native',
]);

// The HTML and SVG elements React DOM creates for a lowercase JSX name. `dataSet` is no prop of theirs (React reports
// it as unknown, a red toast in --dev previews): they get the data-* attributes react-native-web makes of dataSet. A
// custom renderer's lowercase names (@react-three/fiber's <mesh>) are no DOM elements and keep dataSet, and so do custom
// elements (with a dash), whose props React DOM does not check.
const DOM_TAGS = new Set(
  (
    'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption cite code col ' +
    'colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 ' +
    'h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta ' +
    'meter nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script ' +
    'search section select slot small source span strong style sub summary sup table tbody td template textarea ' +
    'tfoot th thead time title tr track u ul var video wbr ' +
    'svg animate animateMotion animateTransform circle clipPath defs desc ellipse feBlend feColorMatrix ' +
    'feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight ' +
    'feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology ' +
    'feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence filter foreignObject g image line ' +
    'linearGradient marker mask metadata mpath path pattern polygon polyline radialGradient rect set stop switch ' +
    'symbol text textPath tspan use view'
  ).split(' '),
);
// @react-three/fiber reads a dashed prop as a path into its Three.js object (`data-source` is `data.source`) and throws
// where that path is missing. So a file that draws a scene (it imports three or @react-three/*, where extend() may name
// an object like a DOM element) keeps dataSet on every lowercase element, and elsewhere the DOM names fiber also renders
// as Three.js objects get nothing: on the web a <path> or <line> is picked through its <svg>, and an <audio> or
// <source> has nothing to pick.
const RENDERER_SHARED_TAGS = new Set(['audio', 'line', 'path', 'source']);
const DRAWS_THREE = /^(three(-[\w.-]+)?|@react-three\/[^/]+)(\/|$)/;

// The deterministic style editor (claude_code_service/style_edit.py) reads one
// fragment per content of a source file from here: <sha1(file)>/<sha1(content)>.json.
// Offsets are JS string (UTF-16) indices into that content.
const STYLE_MAP_DIR = nodePath.join('.expo', 'fastshot-style-map');
// Fragments kept per file, most recently written or edited from first: more than the contents a
// file is built with while Metro's cache lives (a pod's life), few enough for the workspace backup.
const KEPT_CONTENTS = 100;

// The app's root layouts (expo-router's `app/` or `src/app/`).
const ROOT_LAYOUT = /^(src\/)?app\/_layout\.[jt]sx?$/;
// What renders any number of children as they are, by the package it is imported from: one of them can be taken out.
// Another component may need its children as they were (two of them, each cloned in place).
const FREE_HOLDERS = {
  react: ['Fragment', 'React.Fragment'],
  'react-native': ['View', 'ScrollView', 'SafeAreaView', 'KeyboardAvoidingView', 'Pressable', 'TouchableOpacity', 'Text', 'ImageBackground', 'Animated.View', 'Animated.ScrollView'],
  'react-native-reanimated': ['Animated.View', 'Animated.ScrollView'],
  'react-native-safe-area-context': ['SafeAreaView'],
  'expo-linear-gradient': ['LinearGradient'],
  'expo-blur': ['BlurView'],
};
// Calls of an import's members, by package, as written, that neither change nor give out a member: what the import's
// boxes render stays as it is.
const SAFE_CALLS = {
  react: ['use', 'useState', 'useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useRef', 'useMemo', 'useCallback',
    'useContext', 'useReducer', 'useId', 'useTransition', 'useDeferredValue', 'useImperativeHandle', 'useSyncExternalStore',
    'useOptimistic', 'useActionState', 'useDebugValue', 'memo', 'forwardRef', 'createContext', 'createRef', 'lazy',
    'startTransition', 'Children.map', 'Children.forEach', 'Children.count', 'Children.toArray', 'Children.only',
    'cloneElement', 'isValidElement', 'createElement'].map((call) => `React.${call}`),
  'react-native': ['timing', 'spring', 'decay', 'sequence', 'parallel', 'stagger', 'loop', 'delay', 'event', 'add', 'subtract',
    'multiply', 'divide', 'modulo', 'diffClamp', 'Value', 'ValueXY', 'Color', 'createAnimatedComponent'].map((call) => `Animated.${call}`),
  'react-native-reanimated': ['Animated.createAnimatedComponent'],
};
// The packages whose default export is the namespace a listed name starts with.
const DEFAULT_NAMES = { react: 'React', 'react-native-reanimated': 'Animated' };
const SVG_WEB_PREPARE = /[/\\]react-native-svg[/\\](?:src|lib[/\\](?:module|commonjs))[/\\]web[/\\]utils[/\\]prepare\.[jt]s$/;
const NATIVE_CONTAINERS = new Set([
  'View', 'ScrollView', 'SafeAreaView', 'KeyboardAvoidingView', 'Pressable',
  'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'Modal',
]);

function _nativeTextParent(path, state, t) {
  let parent = path.parentPath;
  while (parent && (parent.isJSXFragment() || parent.isJSXExpressionContainer() ||
    parent.isConditionalExpression() || parent.isLogicalExpression() || parent.isArrayExpression())) {
    parent = parent.parentPath;
  }
  if (!parent?.isJSXElement()) return false;
  const name = parent.node.openingElement.name;
  const local = t.isJSXIdentifier(name) ? name.name :
    t.isJSXMemberExpression(name) && t.isJSXIdentifier(name.object) &&
    t.isJSXIdentifier(name.property) && NATIVE_CONTAINERS.has(name.property.name) ? name.object.name : null;
  if (!local) return false;
  const imported = (t.isJSXIdentifier(name) ? state._nativeContainers : state._nativeNamespaces).get(local);
  if (!imported) return false;
  const binding = path.scope.getBinding(local);
  // A function parameter or local component can shadow an imported View.
  return !binding || binding.identifier === imported;
}

function _primitiveState(node, path, state, t) {
  return t.isIdentifier(node) && state._primitiveStateBindings.get(path.scope.getBinding(node.name)?.identifier);
}

function _primitiveChild(node, t, path, state) {
  if (t.isStringLiteral(node)) return node.value !== '';
  if (t.isNumericLiteral(node) || t.isTemplateLiteral(node)) return true;
  if (_primitiveState(node, path, state, t)) return true;
  if (t.isConditionalExpression(node)) return _primitiveChild(node.consequent, t, path, state) || _primitiveChild(node.alternate, t, path, state);
  if (t.isArrayExpression(node)) return node.elements.some(element => element && _primitiveChild(element, t, path, state));
  if (t.isTSAsExpression(node) || t.isTSNonNullExpression(node)) return _primitiveChild(node.expression, t, path, state);
  if (t.isLogicalExpression(node)) {
    const kind = _primitiveState(node.left, path, state, t);
    // A string on the left of && can only render the empty string, which
    // React skips. Numeric state may render zero; || and ?? may render text.
    if (kind && (node.operator !== '&&' || kind === 'number')) return true;
    const literal = t.isStringLiteral(node.left) || t.isNumericLiteral(node.left) ||
      t.isBooleanLiteral(node.left) || t.isNullLiteral(node.left);
    if (literal) {
      const value = t.isNullLiteral(node.left) ? null : node.left.value;
      const returnsLeft = node.operator === '??' ? value != null : node.operator === '&&' ? !value : !!value;
      if (returnsLeft) return _primitiveChild(node.left, t, path, state);
    }
    return _primitiveChild(node.right, t, path, state);
  }
  return false;
}

module.exports = function ({ types: t, template, caller }) {
  const isWeb = caller(meta => meta?.platform === 'web');
  return {
    name: 'source-metadata',
    visitor: {
      JSXText(path, state) {
        // Use Babel's own whitespace normalization: indentation disappears,
        // but a same-line space becomes a real (invalid native) text child.
        if (isWeb && _nativeTextParent(path, state, t) && t.react.buildChildren({ children: [path.node] }).length) {
          throw path.buildCodeFrameError('Native container text must be wrapped in <Text>. Remove stray JSX whitespace; preserve visible copy.');
        }
      },
      JSXExpressionContainer(path, state) {
        if (isWeb && _nativeTextParent(path, state, t) && _primitiveChild(path.node.expression, t, path, state)) {
          throw path.buildCodeFrameError('Native container text must be wrapped in <Text>. Use a boolean/ternary condition for optional elements; preserve visible copy.');
        }
      },
      ReturnStatement(path, state) {
        if (isWeb && SVG_WEB_PREPARE.test(state.filename || '') &&
          t.isIdentifier(path.node.argument, { name: 'clean' })) {
          // RNW's View filters accessible; SVG forwards it to a DOM boolean
          // warning instead. Preserve labels/roles and descendant visibility.
          // The iOS subtree-hiding prop has an ARIA equivalent; explicit web
          // visibility wins, including false. Never send native props to DOM.
          path.insertBefore(template.statements.ast`
            if (clean['aria-hidden'] == null && clean.accessibilityHidden == null &&
                clean.accessibilityElementsHidden != null) {
              clean['aria-hidden'] = clean.accessibilityElementsHidden;
            }
            delete clean.accessibilityElementsHidden;
            delete clean.accessible;
            // Simple presses already use clean.onClick. React DOM ignores the
            // generated native responders; retain explicit/richer handlers.
            if (props.onPress && !props.onPressIn && !props.onPressOut && !props.onLongPress) {
              for (const key of ['onStartShouldSetResponder', 'onResponderTerminationRequest',
                'onResponderGrant', 'onResponderMove', 'onResponderRelease', 'onResponderTerminate']) {
                if (props[key] == null) delete clean[key];
              }
            }
          `);
        }
      },
      IfStatement(path, state) {
        // RN supports direction; RNW compiles it to CSS but its dev validator
        // deletes it. Keep only the valid native values, without rewriting app
        // styles (the editor needs their original names and source offsets).
        const test = path.node.test;
        if (isWeb &&
          /[/\\]react-native-web[/\\](?:src|dist(?:[/\\]cjs)?)[/\\]exports[/\\]StyleSheet[/\\]validate\.js$/.test(state.filename || '') &&
          t.isBinaryExpression(test, { operator: '===' }) &&
          t.isIdentifier(test.left, { name: 'prop' }) &&
          t.isStringLiteral(test.right, { value: 'direction' })) {
          path.node.test = t.logicalExpression('&&', test, t.unaryExpression('!',
            t.callExpression(t.memberExpression(
              t.arrayExpression(['inherit', 'ltr', 'rtl'].map(value => t.stringLiteral(value))),
              t.identifier('includes'),
            ), [t.identifier('value')]),
          ));
        }
      },
      StringLiteral(path, state) {
        // react-native-svg 15.x emits a DOM spelling as a React prop for origin.
        // Fix only its web prepare module; preserve rotation and native output.
        if (isWeb && path.node.value === 'transform-origin' &&
          SVG_WEB_PREPARE.test(state.filename || '') &&
          ((path.parentPath.isMemberExpression() && path.parent.computed && path.key === 'property') ||
            (path.parentPath.isObjectProperty() && path.key === 'key'))) {
          path.node.value = 'transformOrigin';
        }
      },
      Program: {
        enter(path, state) {
          // Recorded before preset plugins rewrite react-native imports and drop their bindings.
          state._imports = {};
          // What each import names in its package: its export ('default', '*' for the namespace).
          state._importNames = {};
          state._pressables = new Set();
          state._nativeContainers = new Map();
          state._nativeNamespaces = new Map();
          state._svgShapes = new Set();
          state._tagged = new Map();
          const stateHooks = new Map();
          const reactNamespaces = new Map();
          state._primitiveStateBindings = new WeakMap();
          for (const statement of path.node.body) {
            if (!t.isImportDeclaration(statement)) continue;
            for (const specifier of statement.specifiers) {
              state._imports[specifier.local.name] = statement.source.value;
              state._importNames[specifier.local.name] = t.isImportSpecifier(specifier) ? specifier.imported.name ?? specifier.imported.value
                : t.isImportDefaultSpecifier(specifier) ? 'default' : '*';
              // Every react-native-svg component but the canvas draws at its own coordinates.
              if (statement.source.value === 'react-native-svg' && t.isImportSpecifier(specifier) && !t.isIdentifier(specifier.imported, { name: 'Svg' })) {
                state._svgShapes.add(specifier.local.name);
              }
              if (t.isIdentifier(specifier.imported, { name: 'Pressable' })) state._pressables.add(specifier.local.name);
              if (statement.source.value === 'react') {
                if (t.isIdentifier(specifier.imported, { name: 'useState' })) stateHooks.set(specifier.local.name, specifier.local);
                else if (t.isImportNamespaceSpecifier(specifier) || t.isImportDefaultSpecifier(specifier)) {
                  reactNamespaces.set(specifier.local.name, specifier.local);
                }
              }
              if (['react-native', 'react-native-web', 'react-native-safe-area-context'].includes(statement.source.value)) {
                if (t.isIdentifier(specifier.imported) && NATIVE_CONTAINERS.has(specifier.imported.name)) {
                  state._nativeContainers.set(specifier.local.name, specifier.local);
                } else if (t.isImportNamespaceSpecifier(specifier) ||
                  t.isImportDefaultSpecifier(specifier) || t.isIdentifier(specifier.imported, { name: 'Animated' })) {
                  state._nativeNamespaces.set(specifier.local.name, specifier.local);
                }
              }
            }
          }
          state._drawsThree = Object.values(state._imports).some((source) => DRAWS_THREE.test(source));
          state._sheets = {};
          state._elements = [];
          // Names this content's map, and goes with every key: the pod edits by a key only in the content it was picked in.
          state._sha1 = crypto.createHash('sha1').update(state.file.code).digest('hex');
          // Each element's place among the elements its line starts, in the untransformed file.
          state._ordinals = new Map();
          const counts = {};
          path.traverse({
            VariableDeclarator(variable) {
              if (!isWeb) return;
              const { id, init } = variable.node;
              if (!t.isArrayPattern(id) || !t.isIdentifier(id.elements[0]) || !t.isCallExpression(init)) return;
              const callee = init.callee;
              const direct = t.isIdentifier(callee);
              const local = direct ? callee.name : t.isMemberExpression(callee) && !callee.computed &&
                t.isIdentifier(callee.object) && t.isIdentifier(callee.property, { name: 'useState' }) ? callee.object.name : null;
              const imported = (direct ? stateHooks : reactNamespaces).get(local);
              if (!imported || variable.scope.getBinding(local)?.identifier !== imported) return;
              let initial = init.arguments[0];
              if (t.isArrowFunctionExpression(initial) || t.isFunctionExpression(initial)) {
                initial = t.isBlockStatement(initial.body) ?
                  initial.body.body.length === 1 && t.isReturnStatement(initial.body.body[0]) ? initial.body.body[0].argument : null : initial.body;
              }
              if (t.isStringLiteral(initial) || t.isNumericLiteral(initial) || t.isTemplateLiteral(initial)) {
                // Track the binding, not its spelling, before Expo rewrites imports.
                state._primitiveStateBindings.set(id.elements[0], t.isNumericLiteral(initial) ? 'number' : 'string');
              }
            },
            JSXOpeningElement(element) {
              const { loc, start } = element.node;
              if (loc) state._ordinals.set(start, (counts[loc.start.line] = (counts[loc.start.line] ?? -1) + 1));
            },
          });
        },
        exit(path, state) {
          // The inspector overlay gets the app's navigation: a save's reload opens the edited screen alone, and the
          // editor gives the app back the screens that led to it. A function, called only by the overlay. Not where the
          // layout binds `globalThis` or `require` itself: the bridge would use the app's (the edited screen opens alone).
          if (ROOT_LAYOUT.test(nodePath.relative(state.cwd || process.cwd(), state.filename || '')) &&
            !path.scope.getBinding('globalThis') && !path.scope.getBinding('require')) {
            path.pushContainer('body', template.statement.ast`
              globalThis.__fastshotNavigation = () => require('expo-router').useNavigationContainerRef();
            `);
          }
          if (state._elements.length === 0 || !state._file) return;
          const entries = {};
          for (const element of state._elements) {
            const { styles, boundsMark, ...rest } = element;
            entries[element.key] = rest;
            if (!styles) continue;
            rest.styles = styles.map((entry) => _resolveEntry(entry, state));
            // The bound that wins, when the pod reads it as a number (Python's float of its source: a sign, separators,
            // a decimal point, an exponent; not hex or a constant).
            boundsMark.value = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight']
              .map((name) => [name, _definer(rest.styles, name)])
              .filter(([, info]) => info && /^[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)(e[-+]?[0-9]+)?$/i.test(info.raw.replace(/_/g, '')))
              .map(([name, info]) => `${name}:${Number(info.raw.replace(/_/g, ''))}`)
              .join(' ');
            // Pressable calls a function style with its pressed state: an expression the map cannot see into may be one.
            if (rest.pressable && rest.attr.kind === 'expr' && rest.styles.length === 1 && rest.styles[0].kind === 'unknown') {
              rest.attr = { ...rest.attr, kind: 'function' };
            }
          }
          _writeFragment(state, entries);
        },
      },

      CallExpression(path, state) {
        if (
          t.isMemberExpression(path.node.callee) &&
          t.isIdentifier(path.node.callee.object, { name: 'StyleSheet' }) &&
          t.isIdentifier(path.node.callee.property, { name: 'create' }) &&
          path.node.arguments.length === 1 &&
          t.isObjectExpression(path.node.arguments[0])
        ) {
          const parent = path.parentPath;
          if (!parent.isVariableDeclarator() || !t.isIdentifier(parent.node.id)) return;
          // A spread or computed key among the entries may replace any of them: none is known to be the one in use.
          if (path.node.arguments[0].properties.some((member) => !_propertyName(t, member))) return;
          const declarations = {};
          for (const styleProp of path.node.arguments[0].properties) {
            const key = _propertyName(t, styleProp);
            // Of two entries with one key the last is used; one the map cannot read leaves the key unknown.
            if (t.isObjectExpression(styleProp.value)) declarations[key] = _objectInfo(t, styleProp.value, state.file.code);
            else delete declarations[key];
          }
          // Which elements share an entry: every use of this binding (not of its name, which a local may shadow).
          // Exported, or used other than as `styles.key` or `styles['key']`, any entry may style elements never seen here.
          const binding = parent.scope.getBinding(parent.node.id.name);
          let escaped = !binding || parent.parentPath.parentPath.isExportNamedDeclaration();
          const refs = {};
          for (const ref of binding ? binding.referencePaths : []) {
            const key = ref.parentPath.isMemberExpression({ object: ref.node }) ? _memberKey(t, ref.parent) : null;
            if (key === null) escaped = true;
            // Later plugins requeue moved nodes (JSX becomes calls): count each source position once.
            else (refs[key] = refs[key] || new Set()).add(ref.node.start);
          }
          // Made at module scope, its spreads are the same objects for every element and every copy it styles.
          state._sheets[parent.node.id.start] = { declarations, refs, escaped, module: path.scope === path.scope.getProgramParent() };
        }
      },

      JSXOpeningElement(path, state) {
        const loc = path.node.loc;
        if (!loc) return;

        const elementName = path.node.name;
        if (t.isJSXIdentifier(elementName) && elementName.name === 'Fragment') return;
        if (
          t.isJSXMemberExpression(elementName) &&
          elementName.property.name === 'Fragment'
        )
          return;

        const filename = state.filename || '';
        const cwd = state.cwd || process.cwd();
        const relativeFile = filename.startsWith(cwd)
          ? filename.slice(cwd.length + 1)
          : filename;
        if (relativeFile.includes('node_modules')) return;
        state._file = relativeFile;

        let root = elementName;
        while (t.isJSXMemberExpression(root)) {
          root = root.object;
        }
        const binding = t.isJSXIdentifier(root) && path.scope.getBinding(root.name);
        if (binding && binding.path.parentPath.isImportDeclaration()) {
          const source = binding.path.parentPath.node.source.value;
          if (
            !source.startsWith('.') &&
            !source.startsWith('/') &&
            !source.startsWith('@/') &&
            !_isForwarder(source)
          ) {
            return;
          }
        }

        let componentName = '';
        let current = path.parentPath;
        while (current) {
          if (current.isFunctionDeclaration() && current.node.id) {
            componentName = current.node.id.name;
            break;
          }
          if (current.isVariableDeclarator() && t.isIdentifier(current.node.id)) {
            componentName = current.node.id.name;
            break;
          }
          current = current.parentPath;
        }

        const line = loc.start.line;
        // Elements written on one line get `#1`, `#2`... after the line. Style edits keep every line and
        // every element, so a key picked before an edit still names the same element after it.
        const ordinal = state._ordinals.get(path.node.start);
        const position = `${relativeFile}:${line}${ordinal ? `#${ordinal}` : ''}`;
        const sourceValue = componentName ? `${componentName}@${position}` : position;

        // Read before the dataSet attribute below is added: new nodes carry no offsets.
        const code = state.file.code;
        const nameNode = path.node.typeArguments || path.node.typeParameters || elementName;
        const element = {
          key: sourceValue,
          line,
          name: code.slice(elementName.start, elementName.end),
          // A forwarder's component takes a style array; an app component's style prop may not.
          // Not a parameter or local named like an import. The preset may have removed the import's declaration by now,
          // leaving its binding, of kind 'module'.
          host: t.isJSXIdentifier(root) && (!binding || binding.kind === 'module') && _isForwarder(state._imports[root.name] || ''),
          pressable: /(^|\.)Pressable$/.test(code.slice(elementName.start, elementName.end)) || state._pressables.has(root.name) || undefined,
          nameEnd: nameNode.end,
          attr: null,
        };
        // The words the element shows, written inside it as one literal (`<Text>Save</Text>`): the editor changes them there.
        const words = _ownWords(t, path.parent, code);
        if (words) element.text = words;
        // Or the prop of its component it shows alone (`<Text>{label}</Text>` in `function Chip({ label })`): words given
        // to the component as a string are changed where they are given.
        const wordsProp = !words && _wordsProp(t, path.parentPath, state, relativeFile);
        // Attributes written as one string (`label="Save"`) that no spread after them replaces: the words a component shows
        // from them are changed where they are written.
        const strings = _strings(t, path.node, code);
        if (strings) element.strings = strings;
        // The whole element, for deleting it: to nothing among JSX children, to null where it is a value.
        const owner = _renderedIn(t, path.parentPath, state);
        if (owner) element.range = { start: path.parent.start, end: path.parent.end, child: owner === path.parentPath.parentPath };
        // Offsets do not move a react-native-svg shape.
        if (t.isJSXIdentifier(root) && state._svgShapes.has(root.name)) element.svg = true;
        const styleAttr = path.node.attributes.findLast(
          (attr) =>
            t.isJSXAttribute(attr) &&
            t.isJSXIdentifier(attr.name) &&
            attr.name.name === 'style',
        );
        // `<View style={s} {...props} />`: a spread after the style (or with no style) may replace it.
        const spreadAt = path.node.attributes.findLastIndex((attr) => t.isJSXSpreadAttribute(attr));
        if (spreadAt > path.node.attributes.indexOf(styleAttr)) element.spreadOverStyle = true;
        if (styleAttr && t.isJSXExpressionContainer(styleAttr.value)) {
          const expr = _unwrap(t, styleAttr.value.expression);
          element.attr = {
            start: expr.start,
            end: expr.end,
            kind: t.isObjectExpression(expr)
              ? 'object'
              : t.isArrayExpression(expr)
                ? 'array'
                : t.isFunction(expr)
                  ? 'function'
                  : 'expr',
          };
          const last = t.isArrayExpression(expr) && expr.elements.findLast(Boolean);
          if (last) element.attr.lastEnd = last.end;
          element.styles = _collectStyleEntries(t, expr, code, path.scope);
        } else if (styleAttr) {
          element.attr = { kind: 'expr', start: -1, end: -1 };
          element.styles = [{ kind: 'unknown' }];
        }
        // The packages' components that take a `source` draw it as a picture; an app's own may mean anything by it.
        const imageAttr =
          element.host &&
          path.node.attributes.findLast((attr) => t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name, { name: 'source' }));
        if (imageAttr) {
          element.image = spreadAt > path.node.attributes.indexOf(imageAttr) ? { kind: 'other' } : _imageSource(t, imageAttr.value, code);
        }
        state._elements.push(element);

        const sourceProp = t.objectProperty(
          t.identifier('source'),
          t.stringLiteral(sourceValue),
        );
        const hashProp = t.objectProperty(t.identifier('sourceHash'), t.stringLiteral(state._sha1));
        // The inspector tells an image from a box by this, a picture that failed to load included.
        const marks = imageAttr ? [['sourceImage', t.numericLiteral(1)]] : [];
        // The size bounds its own styles write as numbers, which a size preview may move as the save does: known once
        // the file's StyleSheets are read (see exit).
        if (element.styles) marks.push(['sourceBounds', (element.boundsMark = t.stringLiteral(''))]);
        // What a person presses: a move of what it holds alone (a button's icon) moves it instead, or the visible button
        // would leave its touch area behind.
        const pressed =
          element.pressable ||
          path.node.attributes.some((attr) => t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name) && /^on(Long)?Press$/.test(attr.name.name));
        if (pressed) marks.push(['sourcePress', t.numericLiteral(1)]);

        // A lowercase JSX name is a string tag, never a binding.
        const tag = t.isJSXIdentifier(elementName) && !state._drawsThree && elementName.name;
        // Words the editor can change where they are written: its own, or those of the attributes named (an HTML
        // element's attributes are no words it shows).
        // As written, as React renders them: the overlay changes them there only while the element shows these.
        if (words) marks.push(['sourceText', t.stringLiteral(_renderedWords(t, path.parent))]);
        // Whose prop: the overlay finds that component's instance above the element by the id its function carries, and
        // changes the words where that instance is given them, never where another element is given a like prop.
        if (wordsProp) marks.push(['sourceWordsProp', t.stringLiteral(wordsProp.prop)], ['sourceWordsOf', t.stringLiteral(wordsProp.owner)]);
        if (strings && !DOM_TAGS.has(tag)) {
          marks.push(['sourceStrings', t.stringLiteral(JSON.stringify(Object.fromEntries(Object.entries(strings).map(([name, string]) => [name, string.value]))))]);
        }
        if (RENDERER_SHARED_TAGS.has(tag)) return;
        if (DOM_TAGS.has(tag)) {
          // What react-native-web renders for dataSet: `data-` and each key hyphenated, with its value. An element that
          // writes any of these attributes itself keeps its own, as a user-written dataSet's source is kept below.
          const named = path.node.attributes.some(
            (attr) => t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name) && /^data-source(-|$)/.test(attr.name.name),
          );
          if (!named) {
            for (const [key, value] of [['source', t.stringLiteral(sourceValue)], ['sourceHash', t.stringLiteral(state._sha1)], ...marks]) {
              path.node.attributes.push(
                t.jsxAttribute(t.jsxIdentifier(`data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`), t.jsxExpressionContainer(value)),
              );
            }
          }
          return;
        }

        const existingDataSet = path.node.attributes.find(
          (attr) =>
            t.isJSXAttribute(attr) &&
            t.isJSXIdentifier(attr.name) &&
            attr.name.name === 'dataSet',
        );

        if (existingDataSet && t.isJSXExpressionContainer(existingDataSet.value)) {
          const expr = existingDataSet.value.expression;
          if (t.isObjectExpression(expr)) {
            const hasSource = expr.properties.some(
              (p) => t.isObjectProperty(p) && t.isIdentifier(p.key, { name: 'source' }),
            );
            if (!hasSource) {
              expr.properties.push(sourceProp, hashProp, ...marks.map(([key, value]) => t.objectProperty(t.identifier(key), value)));
            }
          }
        } else {
          // React Native Web enumerates dataSet's own keys into data-* attributes,
          // so an empty array carrying `source` renders the same data-source as an
          // object. A package component that reads dataSet as its own prop
          // (react-native-gifted-charts: multi-series data) then sees an empty
          // list instead of an object and does not throw on .map/.length.
          // Built through a program-unique temp declared at module scope, so the
          // emitted code references no global an app binding could shadow and
          // the temp is visible from any JSX position (parameter defaults, class
          // fields, rest-parameter arrows).
          const tag = path.scope.generateUidIdentifier('src');
          path.scope.getProgramParent().push({ id: tag });
          path.node.attributes.push(
            t.jsxAttribute(
              t.jsxIdentifier('dataSet'),
              t.jsxExpressionContainer(
                t.sequenceExpression([
                  t.assignmentExpression('=', t.cloneNode(tag), t.arrayExpression([])),
                  t.assignmentExpression(
                    '=',
                    t.memberExpression(t.cloneNode(tag), t.identifier('source')),
                    t.stringLiteral(sourceValue),
                  ),
                  t.assignmentExpression(
                    '=',
                    t.memberExpression(t.cloneNode(tag), t.identifier('sourceHash')),
                    t.stringLiteral(state._sha1),
                  ),
                  ...marks.map(([key, value]) =>
                    t.assignmentExpression('=', t.memberExpression(t.cloneNode(tag), t.identifier(key)), value),
                  ),
                  t.cloneNode(tag),
                ]),
              ),
            ),
          );
        }
      },
    },
  };
};

function _isForwarder(source) {
  return [...DATA_SET_FORWARDERS].some((entry) => source === entry || source.startsWith(entry + '/'));
}

function _propertyName(t, prop) {
  if (!t.isObjectProperty(prop) || prop.computed) return null;
  if (t.isIdentifier(prop.key)) return prop.key.name;
  if (t.isStringLiteral(prop.key)) return prop.key.value;
  return null;
}

// `styles.key` or `styles['key']`; null for any other use of `styles`.
function _memberKey(t, member) {
  if (!member.computed && t.isIdentifier(member.property)) return member.property.name;
  if (member.computed && t.isStringLiteral(member.property)) return member.property.value;
  return null;
}

function _isLiteral(t, node) {
  return (
    t.isNumericLiteral(node) ||
    t.isStringLiteral(node) ||
    (t.isUnaryExpression(node) && node.operator === '-' && t.isNumericLiteral(node.argument))
  );
}

// Every member of a style object, literal or not, with the offsets needed to
// replace a value or append a property after the last member.
function _objectInfo(t, objExpr, code) {
  const props = {};
  let lastEnd = -1;
  let spreadEnd = -1;
  for (const member of objExpr.properties) {
    lastEnd = member.end;
    const name = _propertyName(t, member);
    // A spread, a computed key or a method may set any property: the members before it are not known to win.
    if (!name) {
      spreadEnd = member.end;
      continue;
    }
    const value = member.value;
    props[name] = {
      start: value.start,
      end: value.end,
      raw: code.slice(value.start, value.end),
      literal: _isLiteral(t, value),
      line: value.loc.start.line,
    };
    if (member.shorthand) props[name].shorthand = true;
    // `active ? a : b`, `active && a`: one value per state; replacing it would erase the difference.
    if (t.isConditionalExpression(_unwrap(t, value)) || t.isLogicalExpression(_unwrap(t, value))) props[name].state = true;
  }
  return { start: objExpr.start, end: objExpr.end, props, lastEnd, spreadEnd };
}

function _isEmptyStyle(t, node) {
  return (
    t.isNullLiteral(node) ||
    t.isBooleanLiteral(node, { value: false }) ||
    t.isIdentifier(node, { name: 'undefined' })
  );
}

function _branch(t, wrapped, code, scope) {
  const node = _unwrap(t, wrapped);
  if (_isEmptyStyle(t, node)) return { kind: 'empty' };
  if (t.isObjectExpression(node)) return { kind: 'inline', ..._objectInfo(t, node, code) };
  const key = t.isMemberExpression(node) && t.isIdentifier(node.object) ? _memberKey(t, node) : null;
  if (key !== null) {
    const binding = scope.getBinding(node.object.name);
    return { kind: 'ref', sheet: binding && binding.identifier.start, varName: node.object.name, key };
  }
  return null;
}

// Where an image's source can be swapped for a project asset: the path inside
// `require('...')`, or a literal `{ uri: '...' }` / string source. A source that
// comes from data (`source={photo}`) is not recorded: swapping it here would
// change every image the data feeds.
function _imageSource(t, value, code) {
  if (t.isStringLiteral(value)) return { kind: 'uri', start: value.start, end: value.end, attr: true };
  if (!t.isJSXExpressionContainer(value)) return { kind: 'other' };
  const expr = _unwrap(t, value.expression);
  if (
    t.isCallExpression(expr) &&
    t.isIdentifier(expr.callee, { name: 'require' }) &&
    expr.arguments.length === 1 &&
    t.isStringLiteral(expr.arguments[0])
  ) {
    const arg = expr.arguments[0];
    return { kind: 'require', start: arg.start, end: arg.end, raw: code.slice(arg.start, arg.end) };
  }
  const uri = t.isObjectExpression(expr) && expr.properties.length === 1 && expr.properties[0];
  if (t.isStringLiteral(expr) || (uri && _propertyName(t, uri) === 'uri' && t.isStringLiteral(uri.value))) {
    return { kind: 'uri', start: expr.start, end: expr.end };
  }
  return { kind: 'other' };
}

// The children of a JSX element React renders: not whitespace that spans lines, not empty `{}`.
function _children(t, element) {
  return element.children.filter((child) =>
    !(t.isJSXText(child) && !t.react.buildChildren({ children: [child] }).length) &&
    !(t.isJSXExpressionContainer(child) && t.isJSXEmptyExpression(child.expression)));
}

// A function's name: its own, or the variable it is assigned to; '' for none.
function _functionName(fn) {
  return (fn && (fn.node.id?.name || (fn.parentPath.isVariableDeclarator() && fn.parentPath.node.id.name))) || '';
}

// The prop of the component the element is written in that the element shows as its one child, and that component's id:
// `{label}` destructured from the component's props, or `{props.label}`. Only a component's (a capitalized function's)
// first parameter, and only as given: not a default the component falls back to, nor a value it reassigns.
function _wordsProp(t, element, state, file) {
  const children = _children(t, element.node);
  const expr = children.length === 1 && t.isJSXExpressionContainer(children[0]) && children[0].expression;
  const name = t.isIdentifier(expr) ? expr.name : t.isMemberExpression(expr) && !expr.computed && t.isIdentifier(expr.object) ? expr.object.name : null;
  const binding = name && element.scope.getBinding(name);
  const fn = binding && binding.kind === 'param' && binding.path.parentPath;
  if (!fn || !binding.constant || !fn.isFunction() || fn.node.params[0] !== binding.path.node || !/^[A-Z]/.test(_functionName(fn))) return null;
  let prop = null;
  if (t.isMemberExpression(expr)) prop = t.isIdentifier(binding.path.node) && t.isIdentifier(expr.property) ? expr.property.name : null;
  else {
    const property = t.isObjectPattern(binding.path.node) && binding.path.node.properties.find((member) =>
      t.isObjectProperty(member) && member.value === binding.identifier);
    prop = property && _propertyName(t, property);
  }
  const owner = prop && _componentId(t, fn, state, file);
  return owner ? { prop, owner } : null;
}

// The id of a component's function, unique in its file (its name, file and offset), which the function is registered
// under in `globalThis.__fastshotComponents` (a WeakMap: nothing is written on the app's function) for the overlay to find
// its instances: inside its body by its own name, or after the variable an arrow is declared as, where a statement can
// go. Null when neither names that very function for good (an arrow inside memo, a name shadowed inside or reassigned),
// or when the app binds `globalThis` or `WeakMap` where the registration would run: its words are the AI's.
function _componentId(t, fn, state, file) {
  if (state._tagged.has(fn.node)) return state._tagged.get(fn.node);
  if (fn.scope.getBinding('globalThis') || fn.scope.getBinding('WeakMap')) {
    state._tagged.set(fn.node, null);
    return null;
  }
  const id = `${_functionName(fn)}@${file}:${fn.node.start}`;
  const registry = () => t.memberExpression(t.identifier('globalThis'), t.identifier('__fastshotComponents'));
  const tag = (name) => t.expressionStatement(t.callExpression(t.memberExpression(
    t.logicalExpression('||', registry(), t.assignmentExpression('=', registry(), t.newExpression(t.identifier('WeakMap'), []))), t.identifier('set')),
  [t.identifier(name), t.stringLiteral(id)]));
  const own = fn.node.id && fn.scope.getBinding(fn.node.id.name);
  const declarator = fn.parentPath;
  const declared = declarator.isVariableDeclarator() && t.isIdentifier(declarator.node.id) && declarator.scope.getBinding(declarator.node.id.name);
  const statement = declared && declarator.parentPath;
  let tagged = id;
  if (own && own.path === fn && own.constant) fn.get('body').unshiftContainer('body', tag(fn.node.id.name));
  else if (!fn.node.id && declared && declared.constant && (statement.parentPath.isProgram() || statement.parentPath.isBlockStatement() ||
    statement.parentPath.isExportNamedDeclaration())) statement.insertAfter(tag(declarator.node.id.name));
  else tagged = null;
  state._tagged.set(fn.node, tagged);
  return tagged;
}

// The JSX element an element renders in, through the expressions and callbacks (a list's map) that put it there, when
// that one renders any number of children (FREE_HOLDERS) and removing it leaves it other children to render; null when
// it is the one child, which an element may need (a TouchableWithoutFeedback takes exactly one), when another component
// renders it (it may need its children as they were), when it is what a component returns (rendered wherever the
// component is used), or when what renders it is not in sight: a prop's value (the component given it may clone it, or
// need one), a variable's.
function _renderedIn(t, element, state) {
  // A list's rows: removed from every row, the list renders an array either way.
  let listed = false;
  for (let up = element.parentPath; up; up = up.parentPath) {
    if (up.isJSXFragment()) return listed || _children(t, up.node).length > 1 ? up : null;
    if (up.isJSXElement()) {
      const name = up.node.openingElement.name;
      let root = name;
      while (t.isJSXMemberExpression(root)) root = root.object;
      // The import itself, under its own name, not a local or parameter of that name.
      const binding = up.scope.getBinding(root.name);
      const free = (t.isJSXIdentifier(name) && /^[a-z]/.test(name.name)) || (_isImport(up, root.name, state) &&
        (FREE_HOLDERS[state._imports[root.name]] || []).includes(state.file.code.slice(name.start, name.end)) &&
        (!binding || binding.referencePaths.every((ref) => _rendersOrCalls(ref, state))));
      return free && (listed || _children(t, up.node).length > 1) ? up : null;
    }
    if (up.isFunction() && /^[A-Z]/.test(_functionName(up))) return null;
    const mapped = up.isCallExpression() && t.isMemberExpression(up.node.callee) && t.isIdentifier(up.node.callee.property, { name: 'map' });
    listed = listed || mapped;
    const passes = mapped || up.isJSXExpressionContainer() || up.isLogicalExpression() || up.isConditionalExpression() ||
      up.isParenthesizedExpression() || up.isTSAsExpression() || up.isTSNonNullExpression() || up.isFunction() ||
      up.isReturnStatement() || up.isBlockStatement();
    if (!passes) return null;
  }
  return null;
}

// Whether a name, where it is used, is the import of that name itself: its binding is the module's (the preset may have
// removed the import's declaration by now, leaving its binding, of kind 'module'), imported under its own name, or as
// the package's default that the name stands for (`React`, reanimated's `Animated`).
function _isImport(path, local, state) {
  const binding = path.scope.getBinding(local);
  const named = state._importNames[local];
  return (!binding || binding.kind === 'module') &&
    (named === local || ((named === 'default' || named === '*') && DEFAULT_NAMES[state._imports[local]] === local));
}

// Whether a reference to an import renders it or what it holds (a JSX name: `View`, `Animated.View`), makes one of the
// SAFE_CALLS (`Animated.timing(…)`, `new Animated.Value(0)`, `React.useState(…)`), or names a type. Anything else may
// change what it renders: a member written, replaced or deleted through any syntax (`Animated.View = …`,
// `({ View: Animated.View } = …)`, `View.render = …`, `Animated.__defineGetter__(…)`), or the import or a member handed
// on, where it may be (`Object.assign(Animated, …)`, `createElement(View).type`).
function _rendersOrCalls(ref, state) {
  if (ref.findParent((up) => up.isTSTypeAnnotation() || up.isTSTypeParameterInstantiation() || up.isTSTypeQuery() ||
    up.isTSTypeAliasDeclaration() || up.isTSInterfaceDeclaration())) return true;
  let top = ref;
  for (let up = top.parentPath; up; up = top.parentPath) {
    const member = (up.isMemberExpression() || up.isOptionalMemberExpression() || up.isJSXMemberExpression()) && up.node.object === top.node;
    if (!member && !up.isTSAsExpression() && !up.isTSNonNullExpression() && !up.isTSSatisfiesExpression() && !up.isParenthesizedExpression()) break;
    top = up;
  }
  const used = top.parentPath;
  return ((used.isJSXOpeningElement() || used.isJSXClosingElement()) && top.key === 'name') ||
    ((used.isCallExpression() || used.isNewExpression()) && top.key === 'callee' && ref.isIdentifier() &&
      _isImport(ref, ref.node.name, state) &&
      (SAFE_CALLS[state._imports[ref.node.name]] || []).includes(state.file.code.slice(top.node.start, top.node.end)));
}

// The element's one child that is literal words, with the offsets of the words alone (not the lines around them); none
// when other children or an expression make what it shows.
function _ownWords(t, element, code) {
  const children = _children(t, element);
  if (children.length !== 1) return null;
  const [child] = children;
  if (t.isJSXText(child)) {
    const raw = code.slice(child.start, child.end);
    const start = child.start + raw.length - raw.trimStart().length;
    const end = child.end - (raw.length - raw.trimEnd().length);
    return { kind: 'jsx', start, end, raw: code.slice(start, end) };
  }
  const value = t.isJSXExpressionContainer(child) && child.expression;
  if (t.isStringLiteral(value) || (t.isTemplateLiteral(value) && !value.expressions.length)) {
    return { kind: 'string', start: value.start, end: value.end, raw: code.slice(value.start, value.end) };
  }
  return null;
}

// The words an element's one literal child renders, as React gets them (JSX text with its line breaks collapsed).
function _renderedWords(t, element) {
  const [child] = _children(t, element);
  if (t.isJSXText(child)) return t.react.buildChildren({ children: [child] })[0].value;
  return t.isStringLiteral(child.expression) ? child.expression.value : child.expression.quasis[0].value.cooked;
}

// The element's attributes written as one string, by name, where no spread after them may replace them.
function _strings(t, opening, code) {
  const spreadAt = opening.attributes.findLastIndex((attr) => t.isJSXSpreadAttribute(attr));
  const strings = {};
  opening.attributes.forEach((attr, at) => {
    if (at < spreadAt || !t.isJSXAttribute(attr) || !t.isJSXIdentifier(attr.name)) return;
    const value = t.isJSXExpressionContainer(attr.value) ? attr.value.expression : attr.value;
    if (t.isStringLiteral(value) || (t.isTemplateLiteral(value) && !value.expressions.length)) {
      // A bare attribute string (`label="Save"`) takes no escapes; one in braces is JavaScript.
      const bare = attr.value === value;
      strings[attr.name.name] = { start: value.start, end: value.end, raw: code.slice(value.start, value.end), bare,
        // As React gets it: a bare one with each line break and the indent after it as a space (the JSX transform's).
        value: bare ? value.value.replace(/\n\s+/g, ' ') : t.isStringLiteral(value) ? value.value : value.quasis[0].value.cooked };
    }
  });
  return Object.keys(strings).length ? strings : null;
}

function _unwrap(t, node) {
  while (t.isTSAsExpression(node) || t.isTSSatisfiesExpression(node) || t.isTSNonNullExpression(node) || t.isParenthesizedExpression(node)) {
    node = node.expression;
  }
  return node;
}

function _collectStyleEntries(t, node, code, scope) {
  const expr = _unwrap(t, node);
  if (t.isArrayExpression(expr)) {
    const entries = [];
    for (const el of expr.elements) {
      if (!el) continue;
      if (t.isSpreadElement(el)) entries.push({ kind: 'unknown' });
      else entries.push(..._collectStyleEntries(t, el, code, scope));
    }
    return entries;
  }
  if (_isEmptyStyle(t, expr)) return [];
  const direct = _branch(t, expr, code, scope);
  if (direct) return [direct];
  // `cond && styles.x`, `cond ? a : b`, `a || b`, `a ?? b`: a state-dependent style. Where its
  // branches are known, a property none of them sets can be edited past it.
  const branches =
    t.isLogicalExpression(expr, { operator: '&&' })
      ? [expr.right]
      : t.isLogicalExpression(expr)
        ? [expr.left, expr.right]
        : t.isConditionalExpression(expr)
          ? [expr.consequent, expr.alternate]
          : null;
  if (branches) return [{ kind: 'cond', branches: branches.map((node) => _branch(t, node, code, scope) || { kind: 'unknown' }) }];
  return [{ kind: 'unknown' }];
}

function _resolveRef(branch, state) {
  if (branch.kind !== 'ref') return branch;
  const sheet = state._sheets[branch.sheet];
  const declaration = sheet && sheet.declarations[branch.key];
  if (!declaration) return null;
  const shared = sheet.escaped ? 'exported' : (sheet.refs[branch.key] || new Set()).size;
  return { kind: 'sheet', ref: `${branch.varName}.${branch.key}`, shared, ...(sheet.module && { module: true }), ...declaration };
}

// What sets a property last, as the pod reads the map (style_edit._definer): the info of the object or StyleSheet
// entry of this file that does, when nothing after it (a condition, an entry the map cannot see into, a spread) may
// override it; else null.
function _definer(styles, prop) {
  for (let i = styles.length - 1; i >= 0; i--) {
    const style = styles[i];
    if (style.kind === 'cond') {
      if (style.props.includes(prop) || style.spread) return null;
      continue;
    }
    if (style.kind === 'unknown') return null;
    const info = style.props[prop];
    if (info) return info.state || info.start < style.spreadEnd ? null : info;
    if (style.spreadEnd >= 0) return null;
  }
  return null;
}

function _resolveEntry(entry, state) {
  if (entry.kind === 'ref') return _resolveRef(entry, state) || { kind: 'unknown' };
  if (entry.kind !== 'cond') return entry;
  const props = new Set();
  for (const branch of entry.branches) {
    const resolved = _resolveRef(branch, state);
    // A state's style the map cannot see into, or with a spread or computed key, may set any property in that state.
    if (!resolved || resolved.kind === 'unknown' || resolved.spreadEnd >= 0) return { kind: 'cond', props: [...props], spread: true };
    Object.keys(resolved.props || {}).forEach((name) => props.add(name));
  }
  return { kind: 'cond', props: [...props] };
}

function _writeFragment(state, entries) {
  const cwd = state.cwd || process.cwd();
  const file = state._file;
  const sha1 = state._sha1;
  // Metro does not transform again (and this plugin does not run) for a content it has cached: an
  // edit back to such a content finds the fragment written when that content was first built.
  const dir = nodePath.join(cwd, STYLE_MAP_DIR, crypto.createHash('sha1').update(file).digest('hex'));
  fs.mkdirSync(dir, { recursive: true });
  // Metro transforms files in parallel workers: each fragment is written atomically.
  const tmp = nodePath.join(dir, `${sha1}.json.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ version: 2, file, sha1, entries }));
  fs.renameSync(tmp, nodePath.join(dir, `${sha1}.json`));
  const kept = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ name, stat: fs.statSync(nodePath.join(dir, name), { throwIfNoEntry: false }) }))
    .filter((fragment) => fragment.stat)
    .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
  for (const { name } of kept.slice(KEPT_CONTENTS)) fs.rmSync(nodePath.join(dir, name), { force: true });
}
