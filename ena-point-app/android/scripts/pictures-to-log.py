# Prints small copies of the emulator's pictures into the log, for reading where artifacts can't be downloaded.
import base64, glob, io, os, sys
from PIL import Image

for path in sorted(glob.glob(sys.argv[1] + "/*.png")):
    name = os.path.basename(path)
    try:
        picture = Image.open(path).convert("RGB")
    except Exception:
        continue
    picture.thumbnail((480, 1100))
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=70)
    print(f"::group::{name}\nPICTURE {name} {base64.b64encode(out.getvalue()).decode()}\n::endgroup::")
