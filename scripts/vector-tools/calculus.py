"""Allow only bounded real polynomials. Never evaluate model-supplied code."""
import ast, math, re
import sympy as sp

x = sp.Symbol('x', real=True)

def parse(expr):
    expr = expr.replace('^','**').replace('²','**2').replace('³','**3').replace('х','x')
    expr = re.sub(r'(?<=\d)(?=x|\()|(?<=\))(?=x|\()', '*', expr)
    tree = ast.parse(expr.strip(), mode='eval').body
    if sum(1 for _ in ast.walk(tree)) > 60:
        raise ValueError()
    def read(t):
        if isinstance(t, ast.Constant) and type(t.value) in (float,int) and math.isfinite(t.value) and abs(t.value) <= 100000:
            return sp.Rational(str(t.value))
        if isinstance(t,ast.Name) and t.id=='x':
            return x
        if isinstance(t,ast.UnaryOp) and isinstance(t.op,(ast.USub,ast.UAdd)):
            return -read(t.operand) if isinstance(t.op,ast.USub) else read(t.operand)
        if isinstance(t,ast.BinOp):
            a,b=read(t.left),read(t.right)
            if isinstance(t.op,ast.Pow) and isinstance(t.right,ast.Constant) and b.is_Integer and 0<=b<=6:
                result=a**b
            elif isinstance(t.op,ast.Mult): result=a*b
            elif isinstance(t.op,ast.Div) and b.is_number and b!=0: result=a/b
            elif isinstance(t.op,ast.Add): result=a+b
            elif isinstance(t.op,ast.Sub): result=a-b
            else: raise ValueError()
            poly=sp.Poly(result,x)
            if poly.degree()>6 or any(len(str(c))>28 for c in poly.all_coeffs()): raise ValueError()
            return poly.as_expr()
        raise ValueError()
    return read(tree)

def compute(text):
    text=re.sub(r'(?<![а-яё])х(?![а-яё])','x',text.lower()).translate(str.maketrans('−–×·÷','--**/'))
    text=re.sub(r'(?<=\d),(?=\d)', '.',text)
    text=re.sub(r'(?:y|f\(\s*x\s*\))\s*=', ' ', text)
    if re.search(r'[a-zа-яё]{2,}\s*\(\s*[x0-9]|[0-9]\s*[a-wyz]|(?<![a-z])[a-wyz](?![a-z])',text):
        return {}
    parts=re.findall(r'[\d.x²³\s()+*/^=-]+',text)
    for part in sorted(parts,key=len,reverse=True):
        expr=part.strip().rstrip('.')
        if not 1<=len(expr)<=110 or expr.count('=')>1 or expr=='x' and not re.search(r'график|y\s*=|анимац',text): continue
        if not 'x' in expr and not re.fullmatch(r'[\d.()+*/^ -]+',expr): continue
        if not 'x' in expr and not re.search(r'[+*/^-]',expr[1:]): continue
        if '=' in expr and 'x' not in expr: continue
        try:
            a,sep,b=expr.partition('=')
            f=parse(a)
            if sep: f=f-parse(b)
            poly=sp.Poly(f,x)
            if poly.degree() > 6 or any(len(str(c))>20 for c in poly.all_coeffs()): continue
            if 'x' not in expr: return {'expression':expr,'value':str(f)}
            result={'expression':expr,'function':str(f).replace('**','^'),'coefficients':[float(k) for k in poly.all_coeffs()]}
            if poly.degree() in (1,2):
                result['real_roots']=[str(r) for r in sp.solveset(f,x,domain=sp.S.Reals)]
            if 'производн' in text: result['derivative']=str(sp.diff(f,x))
            if 'интеграл' in text: result['antiderivative']=str(sp.integrate(f,x))+' + C'
            return result
        except (ValueError,TypeError,SyntaxError,ZeroDivisionError,OverflowError,sp.PolynomialError):
            continue
    return {}
