class TokenType {}

const TokenTypes = Object.freeze({
    FUN: new TokenType(),
    STR: new TokenType(),
    VAR: new TokenType(),
    LPAREN: new TokenType(),
    RPAREN: new TokenType()
});

class Token {
    /**
     * @param {TokenType} type 词法单元类型。
     * @param {string|null} value 词法单元值。
     * @param {number} position 词法单元在源表达式中的起始位置。
     */
    constructor(type, value, position) {
        this.type = type;
        this.value = value;
        this.position = position;
    }
}

class FunctionDef {
    /**
     * @param {string} name 函数名。
     * @param {Function} body 按参数顺序执行的函数回调。
     * @param {number} arity 函数需要的参数数量；默认取回调的参数数量。
     */
    constructor(name, body, arity = body.length) {
        this.name = name;
        this.arity = arity;
        this.body = body;
    }
}

class FunctionObj {
    /**
     * @param {FunctionDef} fn 函数定义。
     * @param {Function[]} args 函数绑定的参数。
     * @param {boolean} isVar 是否是变量。
     */
    constructor(fn, args = [], isVar = false) {
        this.fn = fn;
        this.args = args;
        this.isVar = isVar;
    }
}

class Tokenizer {
    /**
     * @param {string} source 待读取的表达式。
     * @param {Record<string, FunctionDef>} functions 函数注册表。
     */
    constructor(source, functions) {
        this.#source = source;
        this.#functions = functions;
        this.#position = 0;
    }

    /** @type {string} */
    #source;

    /** @type {Record<string, FunctionDef>} */
    #functions;

    /** @type {number} */
    #position;

    /** @type {Token|null|undefined} */
    #peekedToken;

    /** @returns {Token|null} 下一个词法单元；若已到末尾则返回 null。 */
    peek() {
        if (this.#peekedToken === undefined) {
            this.#peekedToken = this.#readToken();
        }
        return this.#peekedToken;
    }

    /** @returns {boolean} 是否仍有未读取的词法单元。 */
    hasNext() {
        return this.peek() !== null;
    }

    /** @returns {Token|null} 读取并返回下一个词法单元。 */
    next() {
        const token = this.peek();
        this.#peekedToken = undefined;
        return token;
    }

    /**
     * 从表达式读取下一个词法单元。
     * @returns {Token|null} 下一个词法单元；若已到末尾则返回 null。
     * @throws {SyntaxError} 原始字符串缺少分隔符或未闭合时抛出。
     */
    #readToken() {
        while (this.#position < this.#source.length && /\s/.test(this.#source[this.#position])) {
            this.#position++;
        }
        if (this.#position >= this.#source.length) {
            return null;
        }

        const position = this.#position;
        const c = this.#source[this.#position++];
        // 左括号
        if (c === "(") {
            return new Token(TokenTypes.LPAREN, null, position);
        }
        // 右括号
        if (c === ")") {
            return new Token(TokenTypes.RPAREN, null, position);
        }
        // 原始字符串
        if (c === "@") {
            const delimiter = this.#source[this.#position++];
            if (delimiter === undefined) {
                throw new SyntaxError(`位置 ${position} 的原始字符串缺少分隔符`);
            }
            const start = this.#position;
            while (this.#position < this.#source.length && this.#source[this.#position] !== delimiter) {
                this.#position++;
            }
            if (this.#position >= this.#source.length) {
                throw new SyntaxError(`位置 ${position} 的原始字符串未闭合，结束分隔符为 ${delimiter}`);
            }
            const value = this.#source.slice(start, this.#position);
            this.#position++;
            return new Token(TokenTypes.STR, value, position);
        }

        // 普通字符串
        while (this.#position < this.#source.length && !/[\s()]/.test(this.#source[this.#position])) {
            this.#position++;
        }
        const value = this.#source.slice(position, this.#position);
        if (value.startsWith('$')) {
            return new Token(TokenTypes.VAR, value.slice(1), position);
        }
        if (Object.hasOwn(this.#functions, value)) {
            return new Token(TokenTypes.FUN, value, position);
        }
        return new Token(TokenTypes.STR, value, position);
    }
}

class Parser {
    /** @param {Record<string, Function>} functions 函数注册表 */
    constructor(functions) {
        /** @type {Record<string, FunctionDef>} */
        this.#functions = this.#createFunctionRegistry(functions)
    }

    /** @param {Record<string, Function>} functions */
    #createFunctionRegistry(functions) {
        /** @type {Record<string, FunctionDef>} */
        const registry = {}
        Object.entries(functions).forEach(([name, fn]) => {
            registry[name] = new FunctionDef(name, fn);
        });
        return registry;
    }

    /**
     * @type {Record<string, FunctionDef>}
     */
    #functions;

    /**
     * 解析当前表达式或括号分组。
     * @param {Tokenizer} tokenizer 词法分析器。
     * @param {number|null} openingPosition 所属左括号的位置；顶层解析时为 null。
     * @returns {function} 表达式计算结果。
     * @throws {SyntaxError} 表达式结构错误、参数不足或括号不匹配时抛出。
     */
    #expr(tokenizer, openingPosition = null) {
        /** @type {FunctionObj[]} */
        const funBuf = [];
        /** @type {function[]} */
        const argBuf = [];
        let isClosed = false;
        while (tokenizer.hasNext()) {
            const token = tokenizer.next();
            if (token.type === TokenTypes.STR) {
                const value = token.value;
                argBuf.push(() => value);
            } else if (token.type === TokenTypes.FUN) {
                funBuf.push(new FunctionObj(this.#functions[token.value]));
            } else if (token.type === TokenTypes.VAR) {
                const name = token.value;
                funBuf.push(new FunctionObj(new FunctionDef(name, (ctx) => ctx[name], 0), [], true));
            } else if (token.type === TokenTypes.LPAREN) {
                const value = this.#expr(tokenizer, token.position);
                argBuf.push(value);
            } else if (token.type === TokenTypes.RPAREN) {
                if (openingPosition === null) {
                    throw new SyntaxError(`位置 ${token.position} 出现了没有匹配左括号的右括号`);
                }
                isClosed = true;
                break;
            }

            // 规约
            while (funBuf.length > 0) {
                const {fn, args, isVar} = funBuf[funBuf.length - 1];

                if (argBuf.length > 0) {
                    const temp = []
                    while (argBuf.length > 0 && (args.length + temp.length) < fn.arity) {
                        temp.push(argBuf.pop());
                    }
                    temp.reverse().forEach(v => args.push(v))
                }

                if (args.length !== fn.arity) {
                    break
                }

                funBuf.pop();
                const value = function () {
                    if (isVar) {
                        return fn.body(this)
                    }
                    if (args.length === 0) {
                        return fn.body();
                    }
                    const argv = args.map(arg => arg.bind(this))
                    return fn.body(...argv);
                };
                argBuf.push(value);
            }
        }
        if (openingPosition !== null && !isClosed) {
            throw new SyntaxError(`位置 ${openingPosition} 的左括号没有闭合`);
        }
        if (funBuf.length > 0) {
            const {fn, args} = funBuf[funBuf.length - 1];
            throw new SyntaxError(`函数'${fn.name}'参数不足：需要 ${fn.arity} 个参数，当前只有 ${args.length} 个`);
        }
        if (argBuf.length !== 1) {
            throw new SyntaxError(`表达式结果数量错误：预期 1 个值，实际得到 ${argBuf.length} 个`);
        }
        return argBuf[0];
    }

    /**
     * 编译表达式。
     * @param {string} source 待解析的表达式。
     * @returns {Function} 表达式的计算结果。
     * @throws {SyntaxError} 表达式为空或语法无效时抛出。
     */
    compile(source) {
        const tokenizer = new Tokenizer(source, this.#functions);
        if (!tokenizer.hasNext()) {
            throw new SyntaxError("表达式不能为空");
        }
        const fn = this.#expr(tokenizer);
        return ctx => fn.call(ctx);
    }
}

const parser = new Parser({
    plus(a, b) {
        return a() + b();
    }
});

const value = parser.compile("$width plus $height");
console.log(value({width: 100, height: 200}))
// 300
