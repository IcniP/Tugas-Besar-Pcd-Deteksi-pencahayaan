/**
 * exif.js — Parser EXIF JPEG ringan (zero-dependency) untuk aplikasi web PCD ITERA.
 *
 * Memindai segmen APP1 (0xFFE1) berformat TIFF (Intel Little-Endian 0x4949 maupun
 * Motorola Big-Endian 0x4D4D) guna mengekstrak tag IFD0 & ExifIFD yang selaras dengan
 * fungsi `read_exif_metadata()` pada `src/lighting_pipeline.py`:
 *   - 0x010F Make, 0x0110 Model, 0x0112 Orientation
 *   - 0x829A ExposureTime (t, detik), 0x829D FNumber (N), 0x8827/0x8833 ISO, 0x9003 DateTimeOriginal
 *
 * Parameter eksposur digunakan pada Tahap 2 normalisasi radiometrik:
 *   Y_norm = Y_lin * (N^2) / (t * ISO)
 */

(function (global) {
  "use strict";

  function readAscii(view, offset, length) {
    let out = "";
    for (let i = 0; i < length; i++) {
      const c = view.getUint8(offset + i);
      if (c === 0) break;
      out += String.fromCharCode(c);
    }
    return out.trim();
  }

  function readRational(view, offset, littleEndian) {
    const num = view.getUint32(offset, littleEndian);
    const den = view.getUint32(offset + 4, littleEndian);
    return den ? num / den : NaN;
  }

  function parseIFD(view, tiffStart, dirOffset, littleEndian, tags) {
    const absOffset = tiffStart + dirOffset;
    if (absOffset + 2 > view.byteLength) return {};
    const entries = view.getUint16(absOffset, littleEndian);
    const result = {};

    for (let i = 0; i < entries; i++) {
      const entryOffset = absOffset + 2 + i * 12;
      if (entryOffset + 12 > view.byteLength) break;
      const tag = view.getUint16(entryOffset, littleEndian);
      const type = view.getUint16(entryOffset + 2, littleEndian);
      const count = view.getUint32(entryOffset + 4, littleEndian);
      const valOffsetField = entryOffset + 8;

      if (!(tag in tags)) continue;
      const name = tags[tag];

      if (type === 2) {
        // ASCII
        const dataOffset = count <= 4 ? valOffsetField : tiffStart + view.getUint32(valOffsetField, littleEndian);
        if (dataOffset + count <= view.byteLength) {
          result[name] = readAscii(view, dataOffset, count);
        }
      } else if (type === 3) {
        // SHORT (uint16)
        if (count === 1) {
          result[name] = view.getUint16(valOffsetField, littleEndian);
        } else {
          const dataOffset = count <= 2 ? valOffsetField : tiffStart + view.getUint32(valOffsetField, littleEndian);
          result[name] = view.getUint16(dataOffset, littleEndian);
        }
      } else if (type === 4) {
        // LONG (uint32)
        result[name] = view.getUint32(valOffsetField, littleEndian);
      } else if (type === 5) {
        // RATIONAL (2x uint32)
        const dataOffset = tiffStart + view.getUint32(valOffsetField, littleEndian);
        if (dataOffset + 8 <= view.byteLength) {
          result[name] = readRational(view, dataOffset, littleEndian);
        }
      }
    }
    return result;
  }

  function parseExifFromArrayBuffer(buffer) {
    const view = new DataView(buffer);
    const meta = {
      found: false,
      make: "",
      model: "",
      orientation: 1,
      iso: null,
      exposureTime: null,
      fNumber: null,
      dateTimeOriginal: "",
    };

    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
      return meta;
    }

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;

      if (marker === 0xffe1) {
        // APP1 EXIF
        const segLen = view.getUint16(offset, false);
        if (readAscii(view, offset + 2, 4) !== "Exif") {
          offset += segLen;
          continue;
        }
        const tiffStart = offset + 8;
        const endianMarker = view.getUint16(tiffStart, false);
        const littleEndian = endianMarker === 0x4949;
        if (!littleEndian && endianMarker !== 0x4d4d) return meta;

        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const ifd0Tags = {
          0x010f: "Make",
          0x0110: "Model",
          0x0112: "Orientation",
          0x8769: "ExifIFDPointer",
        };
        const ifd0 = parseIFD(view, tiffStart, firstIfdOffset, littleEndian, ifd0Tags);
        meta.make = ifd0.Make || "";
        meta.model = ifd0.Model || "";
        meta.orientation = ifd0.Orientation || 1;
        meta.found = true;

        if (ifd0.ExifIFDPointer) {
          const exifTags = {
            0x829a: "ExposureTime",
            0x829d: "FNumber",
            0x8827: "ISOSpeedRatings",
            0x8833: "ISOSpeed",
            0x9003: "DateTimeOriginal",
          };
          const exifData = parseIFD(view, tiffStart, ifd0.ExifIFDPointer, littleEndian, exifTags);
          if (typeof exifData.ExposureTime === "number" && isFinite(exifData.ExposureTime) && exifData.ExposureTime > 0) {
            meta.exposureTime = exifData.ExposureTime;
          }
          if (typeof exifData.FNumber === "number" && isFinite(exifData.FNumber) && exifData.FNumber > 0) {
            meta.fNumber = exifData.FNumber;
          }
          const iso = exifData.ISOSpeedRatings || exifData.ISOSpeed;
          if (typeof iso === "number" && isFinite(iso) && iso > 0) {
            meta.iso = iso;
          }
          if (exifData.DateTimeOriginal) {
            meta.dateTimeOriginal = exifData.DateTimeOriginal;
          }
        }
        return meta;
      } else if ((marker & 0xff00) !== 0xff00) {
        break;
      } else if (marker === 0xffda || marker === 0xffd9) {
        break;
      } else {
        const len = view.getUint16(offset, false);
        offset += len;
      }
    }
    return meta;
  }

  const ExifReader = { parseExifFromArrayBuffer };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = ExifReader;
  } else {
    global.ExifReader = ExifReader;
  }
})(typeof window !== "undefined" ? window : globalThis);
