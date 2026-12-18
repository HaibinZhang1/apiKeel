import {
  Controller,
  Body,
  Post,
  Inject,
} from '@midwayjs/core';
import { ExportAsApiKeelDto, ExportAsHTMLDto, ExportAsWordDto, ImportApiKeelDto } from '../../types/dto/doc/doc.import.export.js';
import { DocImportAndExportService } from '../../service/doc/doc_import_export.js';

@Controller('/api')
export class DocImportAndExport {
  @Inject()
    docImportAndExportService: DocImportAndExportService;

  /**
   * 导出为html
   */
  @Post('/project/export/html')
  async exportAsHTML(@Body() params: ExportAsHTMLDto) {
    const data = await this.docImportAndExportService.exportAsHTML(params);
    return data;
  }
  /**
   * 导出为word
   */
  @Post('/project/export/word')
  async exportAsWord(@Body() params: ExportAsWordDto) {
    const data = await this.docImportAndExportService.exportAsWord(params);
    return data;
  }
  /**
   * 导出为ApiKeel文档
   */
  @Post('/project/export/json')
  async exportAsApiKeel(@Body() params: ExportAsApiKeelDto) {
    const data = await this.docImportAndExportService.exportAsApiKeel(params);  
    return data;
  }
  /**
   * 导入ApiKeel文档
   */
  @Post('/project/import/moyu')
  async importApiKeel(@Body() params: ImportApiKeelDto) {
    await this.docImportAndExportService.importApiKeel(params);
    return { success: true };
  }
}
