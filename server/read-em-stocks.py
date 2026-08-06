# -*- coding: utf-8 -*-
# 读取东方财富自选股 self_stock.db，输出 JSON 代码列表
# 用法: python read-em-stocks.py [db路径]
import sqlite3, json, sys, os, glob

def find_db():
    # 东财用户目录必须通过环境变量 EM_CONFIG_USER 指定，无硬编码默认路径
    base = os.environ.get('EM_CONFIG_USER', '')
    if not base or not os.path.isdir(base):
        return None
    for name in sorted(os.listdir(base)):
        if not name.isdigit():
            continue
        p = os.path.join(base, name, 'self_stock.db')
        if os.path.isfile(p):
            return p
    return None

def main():
    db_path = sys.argv[1] if len(sys.argv) > 1 else find_db()
    if not db_path or not os.path.isfile(db_path):
        print(json.dumps([]))
        return
    codes = []
    try:
        conn = sqlite3.connect(db_path)
        cur = conn.cursor()
        rows = cur.execute('SELECT group_key, group_id, stock_code_arr FROM selfstock').fetchall()
        conn.close()
        for gk, gid, arr in rows:
            if not arr:
                continue
            # 只取默认自选股组（group_id = '1'）；持仓/组合/自选股计划等其它组不取
            if str(gid) != '1':
                continue
            for item in arr.split(','):
                item = item.strip()
                if '.' not in item:
                    continue
                market, code = item.split('.', 1)
                # 市场位 1=沪 0=深 2=北 3=?
                if not code.isdigit() or len(code) != 6:
                    continue
                # 只过滤明显无效的占位代码（000000）；920xxx 等北交所是合法股票
                if code == '000000':
                    continue
                if code not in codes:
                    codes.append(code)
    except Exception:
        pass
    print(json.dumps(codes))

if __name__ == '__main__':
    main()
