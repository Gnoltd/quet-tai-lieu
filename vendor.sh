#!/bin/sh
# Chép thư viện từ node_modules sang public/vendor để app chạy không cần mạng.
set -e
cd "$(dirname "$0")"
n=node_modules v=public/vendor
mkdir -p $v
cp $n/@techstark/opencv-js/dist/opencv.js $v/
cp $n/@cantoo/pdf-lib/dist/pdf-lib.esm.min.js $v/
# bản UMD khai báo `var fontkit`; thêm export để import được như module
{ grep -v '^//# sourceMappingURL' $n/@cantoo/fontkit/dist/fontkit.umd.min.js; echo 'export default fontkit;'; } > $v/fontkit.js
cp $n/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf $v/
cp $n/tesseract.js/dist/tesseract.esm.min.js $n/tesseract.js/dist/worker.min.js $v/
cp $n/tesseract.js-core/tesseract-core-simd-lstm.wasm.js $v/
cp $n/@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz $v/
cp $n/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz $v/
