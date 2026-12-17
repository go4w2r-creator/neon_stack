#!/usr/bin/env python3
import os
import zipfile

print("Building Neon Stack ZIP archive for Yandex Games...")

os.chdir(os.path.dirname(os.path.abspath(__file__)))
zip_name = "neon_stack_yandex_games.zip"

if os.path.exists(zip_name):
    os.remove(zip_name)

files_to_pack = ["index.html", "style.css", "game.js"]

with zipfile.ZipFile(zip_name, 'w', zipfile.ZIP_DEFLATED) as zipf:
    for file in files_to_pack:
        if os.path.exists(file):
        
            zipf.write(file)
            print(f"Added {file}")
        else:
            print(f"Warning: {file} not found!")

print(f"Successfully created {zip_name}!")
print(f"Size: {os.path.getsize(zip_name)} bytes")
