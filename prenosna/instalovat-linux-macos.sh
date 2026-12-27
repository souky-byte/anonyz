#!/bin/sh
# Zkopíruje Anonyz do domovské složky. Na Linuxu přidá i položku do nabídky aplikací. Práva správce nepotřebuje.
set -eu
cd "$(dirname "$0")"
cil="$HOME/Anonyz"   # ne skrytá složka: do té prohlížeče ze Snapu nevidí
mkdir -p "$cil"
cp anonyz.html anonyz.svg LICENSE NOTICE THIRD_PARTY_LICENSES.txt "$cil/"
if [ "$(uname)" = Linux ]; then
  nabidka="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  mkdir -p "$nabidka"
  cat > "$nabidka/anonyz.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Anonyz
Comment=Anonymizace dokumentů bez internetu
Exec=xdg-open "$cil/anonyz.html"
Icon=$cil/anonyz.svg
Categories=Office;
EOF
  echo "Hotovo. Anonyz najdete v nabídce aplikací a ve složce $cil."
else
  echo "Hotovo. Otevřete soubor $cil/anonyz.html."
fi
