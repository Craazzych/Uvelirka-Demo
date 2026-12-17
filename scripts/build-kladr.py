"""Build the read-only Russian address index from the official KLADR 4.0 DBFs."""
import gzip
import os
import shutil
import sqlite3
import struct
import sys
import tempfile
from pathlib import Path
from itertools import groupby

source = Path(sys.argv[1])
target = Path(sys.argv[2])


def records(name, width):
    with (source / (name + ".DBF")).open("rb") as stream:
        header = stream.read(32)
        count, start, size = struct.unpack_from("<IHH", header, 4)
        if size != width or header[29] != 101:
            raise ValueError(f"Unexpected DBF layout: {name}")
        stream.seek(start)
        for _ in range(count):
            row = stream.read(size)
            if len(row) != size:
                raise ValueError(f"Truncated {name}")
            if row[0] == 32:
                yield row


def decode(raw):
    return raw.decode("cp866").strip()


def objects(name, width, end):
    for row in records(name,width):
        # 00 denotes the current name. Older names must not enter suggestions.
        if row[end:end+2] == b"00":
            yield row[51:end].decode("ascii"), decode(row[1:41]), decode(row[41:51])


def places():
    names = {code:(name,kind) for code,name,kind in objects("KLADR",90,62)}
    for code,(name,kind) in names.items():
        is_city = kind in ("г","г.","г.ф.з.")
        if not is_city and code[5:] == "000000":
            continue
        parents = []
        for n in (2,5,8):
            parent = code[:n].ljust(11,"0")
            if parent == code or parent not in names:
                continue
            title, short = names[parent]
            label = f"{title} {short}"
            if label not in parents:
                parents.append(label)
        rank = 0 if is_city and code[2:] == "000000000" else 1 if is_city else 2 if kind in ("пгт","рп.") else 3
        yield int(code), name, kind, ", ".join(parents), name.lower().replace("ё","е"), rank


def buildings():
    # The DBF is sorted by the 15-digit street code. Keep only explicit
    # designations from NAME, without inferring any numbers between them.
    for code,group in groupby(records("DOMA",105), lambda row:row[61:76]):
        items = []
        for row in group:
            if row[41:51].strip():
                raise ValueError("Unexpected separate KORP column")
            items.extend(item.strip() for item in decode(row[1:41]).split(",") if item.strip())
        if items:
            yield int(code), ",".join(dict.fromkeys(items))


with tempfile.TemporaryDirectory(dir=source) as tmp:
    path = Path(tmp) / "index.sqlite"
    db = sqlite3.connect(path)
    db.executescript("""
      pragma journal_mode=off;
      pragma synchronous=off;
      create table place(id integer primary key, name text, kind text, area text, search text, rank integer);
      create table street(id integer primary key, name text, kind text);
      create table buildings(id integer primary key, numbers text);
    """)
    db.executemany("insert into place values(?,?,?,?,?,?)", places())
    db.execute("create index prefix on place(search)")
    db.executemany("insert into street values(?,?,?)",
                   ((int(code),name,kind) for code,name,kind in objects("STREET",93,66)))
    db.executemany("insert into buildings values(?,?)", buildings())
    db.commit()
    for table in ["place","street","buildings"]:
        print(table,db.execute(f"select count(*) from {table}").fetchone()[0],flush=True)
    print("cities",db.execute("select count(*) from place where rank<=1").fetchone()[0])
    print("houses",db.execute("select sum(1+length(numbers)-length(replace(numbers,',',''))) from buildings").fetchone()[0],flush=True)
    if db.execute("pragma quick_check").fetchone()[0] != "ok":
        raise RuntimeError("Address index integrity check failed")
    db.close()
    with path.open("rb") as src, gzip.GzipFile(filename=str(path)+".gz",mode="wb",mtime=0,compresslevel=5) as dst:
        shutil.copyfileobj(src,dst)
    os.replace(str(path)+".gz",target)
    print(target,target.stat().st_size)
