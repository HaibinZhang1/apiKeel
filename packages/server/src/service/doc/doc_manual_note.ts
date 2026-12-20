import { Context, Inject, Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { Types } from 'mongoose';
import { Doc } from '../../entity/doc/doc.js';
import { DocManualFieldNoteItem, DocManualNote } from '../../entity/doc/doc_manual_note.js';
import { CommonController } from '../../controller/common/common.js';
import {
  SaveDocManualDescriptionDto,
  SaveDocManualFieldNoteDto,
} from '../../types/dto/doc/doc_manual_note.dto.js';
import { LoginTokenInfo } from '../../types/types.js';
import { throwError } from '../../utils/utils.js';

export interface DocManualNotePayload {
  description: string;
  fieldNotes: DocManualFieldNoteItem[];
  updatedBy: string;
  updatedAt: Date | null;
}

export const formatManualNotePayload = (
  record?: (Partial<DocManualNote> & { updatedAt?: Date }) | null
): DocManualNotePayload => {
  return {
    description: typeof record?.description === 'string' ? record.description : '',
    fieldNotes: Array.isArray(record?.fieldNotes) ? record.fieldNotes : [],
    updatedBy: typeof record?.updatedBy === 'string' ? record.updatedBy : '',
    updatedAt: record?.updatedAt || null,
  };
};

@Provide()
export class DocManualNoteService {
  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;

  @InjectEntityModel(DocManualNote)
    manualNoteModel: ReturnModelType<typeof DocManualNote>;

  @Inject()
    commonControl: CommonController;

  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };

  private async resolveManagedDocOperationKey(projectId: string, docId: string): Promise<string> {
    if (!Types.ObjectId.isValid(docId)) {
      throwError(1001, '无效的接口 ID');
    }
    const doc = await this.docModel.findOne(
      { _id: docId, projectId, isEnabled: true, isFolder: false },
      { syncMeta: 1 }
    ).lean();
    if (!doc) {
      throwError(4004, '接口不存在或已被删除');
    }
    if (!doc.syncMeta?.managed || !doc.syncMeta.operationKey) {
      throwError(4003, '仅自动同步生成的接口支持维护独立补充说明与字段备注');
    }
    return doc.syncMeta.operationKey;
  }

  /**
   * 保存管理员手动补充的接口描述（独立于自动扫描描述，按 projectId + operationKey 持久化）
   */
  async saveDescription(params: SaveDocManualDescriptionDto): Promise<DocManualNotePayload> {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'admin');
    const operationKey = await this.resolveManagedDocOperationKey(params.projectId, params.docId);
    const operator = this.ctx.tokenInfo?.loginName || 'admin';
    const description = (params.description ?? '').trim();

    const updated = await this.manualNoteModel.findOneAndUpdate(
      { projectId: params.projectId, operationKey },
      {
        $set: {
          description,
          updatedBy: operator,
        },
        $setOnInsert: {
          projectId: params.projectId,
          operationKey,
          fieldNotes: [],
        },
      },
      { upsert: true, new: true }
    ).lean();

    return formatManualNotePayload(updated);
  }

  /**
   * 保存单个字段的管理员手动补充备注（留空表示清空该字段备注）
   */
  async saveFieldNote(params: SaveDocManualFieldNoteDto): Promise<DocManualNotePayload> {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'admin');
    const operationKey = await this.resolveManagedDocOperationKey(params.projectId, params.docId);
    const operator = this.ctx.tokenInfo?.loginName || 'admin';
    const fieldPath = params.fieldPath.trim();
    const note = (params.note ?? '').trim();
    const statusCode = params.scope === 'response' ? Number(params.statusCode || 200) : 0;

    // 1. 确保文档记录存在
    await this.manualNoteModel.updateOne(
      { projectId: params.projectId, operationKey },
      {
        $setOnInsert: {
          projectId: params.projectId,
          operationKey,
          description: '',
          fieldNotes: [],
          updatedBy: operator,
        },
      },
      { upsert: true }
    );

    // 2. 先移除同 (scope, statusCode, fieldPath) 的旧备注
    await this.manualNoteModel.updateOne(
      { projectId: params.projectId, operationKey },
      {
        $pull: {
          fieldNotes: {
            scope: params.scope,
            statusCode,
            fieldPath,
          },
        },
        $set: {
          updatedBy: operator,
        },
      }
    );

    // 3. 若新备注非空则追加
    if (note.length > 0) {
      await this.manualNoteModel.updateOne(
        { projectId: params.projectId, operationKey },
        {
          $push: {
            fieldNotes: {
              scope: params.scope,
              statusCode,
              fieldPath,
              note,
              updatedBy: operator,
              updatedAt: new Date(),
            },
          },
          $set: {
            updatedBy: operator,
          },
        }
      );
    }

    const latest = await this.manualNoteModel.findOne({
      projectId: params.projectId,
      operationKey,
    }).lean();

    return formatManualNotePayload(latest);
  }
}
