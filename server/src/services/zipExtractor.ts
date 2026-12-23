import fs from 'fs';
import path from 'path';
import yauzl from 'yauzl';

const DEFAULT_MAX_DEM_BYTES = 1024 * 1024 * 1024; // 1 GB

export interface ExtractedDemResult {
  demFileName: string;
  extractedBytes: number;
}

/**
 * 流式从 .zip 压缩包中提取第一个有效的 .dem 文件到目标路径。
 * 边解压边落盘（内存占用极低），内置 1 GB 解压体积上限防止 zip 炸弹。
 */
export function extractFirstDemFromZip(
  zipPath: string,
  destDemPath: string,
  maxBytes: number = DEFAULT_MAX_DEM_BYTES
): Promise<ExtractedDemResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let foundDem = false;
    let openedZip: yauzl.ZipFile | null = null;
    let activeWriteStream: fs.WriteStream | null = null;

    const cleanupPartial = () => {
      try {
        if (fs.existsSync(destDemPath)) fs.unlinkSync(destDemPath);
      } catch {
        // ignore
      }
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        activeWriteStream?.destroy();
      } catch {
        // ignore
      }
      try {
        openedZip?.close();
      } catch {
        // ignore
      }
      cleanupPartial();
      reject(err);
    };

    yauzl.open(zipPath, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        fail(new Error(`无法打开压缩包: ${openErr?.message || '文件已损坏或格式不支持'}`));
        return;
      }

      openedZip = zipfile;

      zipfile.on('error', (err) => {
        fail(new Error(`读取压缩包失败: ${err.message}`));
      });

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (settled || foundDem) return;

        const rawName = entry.fileName || '';
        const baseName = path.basename(rawName);
        if (
          rawName.endsWith('/') ||
          rawName.startsWith('__MACOSX/') ||
          baseName.startsWith('._') ||
          !baseName.toLowerCase().endsWith('.dem')
        ) {
          zipfile.readEntry();
          return;
        }

        foundDem = true;

        if (entry.uncompressedSize > maxBytes) {
          fail(new Error('解压后的 Demo 文件超过 1 GB 上限'));
          return;
        }

        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            fail(new Error(`解压 Demo 文件失败: ${streamErr?.message || '无法读取流'}`));
            return;
          }

          let extractedBytes = 0;
          const writeStream = fs.createWriteStream(destDemPath);
          activeWriteStream = writeStream;

          readStream.on('data', (chunk: Buffer) => {
            extractedBytes += chunk.length;
            if (extractedBytes > maxBytes) {
              readStream.destroy();
              fail(new Error('解压后的 Demo 文件超过 1 GB 上限'));
            }
          });

          readStream.on('error', (err) => {
            fail(new Error(`解压数据流异常: ${err.message}`));
          });

          writeStream.on('error', (err) => {
            fail(new Error(`写入解压文件失败: ${err.message}`));
          });

          writeStream.on('finish', () => {
            if (settled) return;
            settled = true;
            activeWriteStream = null;
            try {
              zipfile.close();
            } catch {
              // ignore
            }
            resolve({
              demFileName: baseName,
              extractedBytes,
            });
          });

          readStream.pipe(writeStream);
        });
      });

      zipfile.on('end', () => {
        if (!settled && !foundDem) {
          fail(new Error('压缩包内未找到 .dem 文件'));
        }
      });

      zipfile.readEntry();
    });
  });
}
