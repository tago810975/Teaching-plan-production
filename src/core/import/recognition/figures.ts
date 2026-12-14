import type { Question, QuestionFigure } from '../../model/types'
import type { DocxImage } from '../docx-reader'

export type FigureWithDescription = QuestionFigure & { description?: string }

export function addFloatingTo(
  target: FigureWithDescription[],
  floating: DocxImage[],
  anchorParagraph = 0,
  placement: QuestionFigure['placement'] = 'right'
): void {
  for (const img of floating) {
    target.push({
      assetId: img.assetId,
      widthEmu: img.widthEmu,
      heightEmu: img.heightEmu,
      placement,
      ...(anchorParagraph > 0 ? { anchorParagraph } : {}),
      ...(img.description !== undefined ? { description: img.description } : {})
    })
  }
}

export function addFloating(
  q: Question,
  floating: DocxImage[],
  anchorParagraph = 0,
  placement: QuestionFigure['placement'] = 'right'
): void {
  addFloatingTo(q.figures as FigureWithDescription[], floating, anchorParagraph, placement)
}
