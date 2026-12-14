import PDFDocument from 'pdfkit';
import { Response } from 'express';
import { InterviewSession, Answer, Scorecard } from '../types';

const BRAND_COLOR = '#6C63FF';
const DARK = '#1A1A2E';
const GRAY = '#64748B';
const LIGHT_GRAY = '#F1F5F9';
const GREEN = '#10B981';
const RED = '#EF4444';
const ORANGE = '#F59E0B';

function scoreColor(score: number): string {
  if (score >= 7) return GREEN;
  if (score >= 4) return ORANGE;
  return RED;
}

export function generatePDF(session: InterviewSession, res: Response): void {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 50, bottom: 50, left: 50, right: 50 },
    bufferPages: true, // needed so the footer loop can switch back to earlier pages
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="interview-${session.id.slice(0, 8)}.pdf"`
  );
  doc.pipe(res);

  const pageWidth = doc.page.width - 100;

  // Header
  doc.rect(0, 0, doc.page.width, 120).fill(DARK);
  doc.fill(BRAND_COLOR).fontSize(28).font('Helvetica-Bold').text('AI Interview Report', 50, 30);
  doc.fill('#FFFFFF').fontSize(12).font('Helvetica').text('Powered by Aria AI Interviewer', 50, 65);
  doc.moveDown();

  // Session metadata box
  doc.y = 140;
  doc.rect(50, doc.y, pageWidth, 100).fill(LIGHT_GRAY).stroke();
  const metaY = doc.y + 15;
  doc.fill(DARK).fontSize(11).font('Helvetica-Bold');

  const role = session.role;
  const difficulty = session.difficulty.charAt(0).toUpperCase() + session.difficulty.slice(1);
  const date = new Date(session.createdAt).toLocaleString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
  const attemptStr = `Attempt #${session.attemptNumber}`;

  doc.text('Role:', 65, metaY).fill(GRAY).font('Helvetica').text(role, 120, metaY);
  doc.fill(DARK).font('Helvetica-Bold').text('Difficulty:', 65, metaY + 22).fill(GRAY).font('Helvetica').text(difficulty, 140, metaY + 22);
  doc.fill(DARK).font('Helvetica-Bold').text('Date:', 65, metaY + 44).fill(GRAY).font('Helvetica').text(date, 110, metaY + 44);
  doc.fill(DARK).font('Helvetica-Bold').text('Attempt:', 320, metaY).fill(GRAY).font('Helvetica').text(attemptStr, 385, metaY);

  const scorecard = session.scorecard;
  if (scorecard) {
    doc.fill(DARK).font('Helvetica-Bold').text('Overall Score:', 320, metaY + 22);
    doc.fill(scoreColor(scorecard.overallScore)).font('Helvetica-Bold').fontSize(13)
      .text(`${scorecard.overallScore.toFixed(1)} / 10`, 430, metaY + 20);
  }

  doc.y = 255;
  doc.moveDown();

  // Scorecard summary
  if (scorecard) {
    doc.fill(BRAND_COLOR).fontSize(16).font('Helvetica-Bold').text('Overall Performance', 50, doc.y);
    doc.moveTo(50, doc.y + 2).lineTo(50 + pageWidth, doc.y + 2).stroke(BRAND_COLOR);
    doc.moveDown(0.5);

    doc.fill(DARK).fontSize(11).font('Helvetica').text(scorecard.summary, 50, doc.y, { width: pageWidth });
    doc.moveDown();

    // Strengths
    if (scorecard.strengths.length > 0) {
      doc.fill(GREEN).fontSize(13).font('Helvetica-Bold').text('✓ Key Strengths', 50, doc.y);
      doc.moveDown(0.3);
      for (const s of scorecard.strengths) {
        doc.fill(DARK).fontSize(10).font('Helvetica').text(`• ${s}`, 60, doc.y, { width: pageWidth - 20 });
        doc.moveDown(0.3);
      }
      doc.moveDown(0.5);
    }

    // Improvement areas
    if (scorecard.improvementAreas.length > 0) {
      doc.fill(ORANGE).fontSize(13).font('Helvetica-Bold').text('⚡ Areas for Improvement', 50, doc.y);
      doc.moveDown(0.3);
      for (const area of scorecard.improvementAreas) {
        doc.fill(DARK).fontSize(10).font('Helvetica').text(`• ${area}`, 60, doc.y, { width: pageWidth - 20 });
        doc.moveDown(0.3);
      }
      doc.moveDown(1);
    }
  }

  // Question breakdown
  doc.addPage();
  doc.fill(BRAND_COLOR).fontSize(16).font('Helvetica-Bold').text('Question-by-Question Breakdown', 50, 50);
  doc.moveTo(50, doc.y + 2).lineTo(50 + pageWidth, doc.y + 2).stroke(BRAND_COLOR);
  doc.moveDown();

  const answers: Answer[] = session.answers;

  for (let i = 0; i < answers.length; i++) {
    const answer = answers[i];
    if (doc.y > 680) doc.addPage();

    const qScore = answer.score;
    const boxY = doc.y;

    // Question header
    doc.rect(50, boxY, pageWidth, 28).fill(DARK);
    doc.fill('#FFFFFF').fontSize(11).font('Helvetica-Bold')
      .text(`Q${i + 1}  ${answer.questionText}`, 58, boxY + 8, { width: pageWidth - 80 });
    doc.fill(scoreColor(qScore)).fontSize(12).font('Helvetica-Bold')
      .text(`${qScore}/10`, 50 + pageWidth - 40, boxY + 8);

    doc.y = boxY + 35;

    // Candidate answer
    doc.fill(GRAY).fontSize(9).font('Helvetica-Bold').text('CANDIDATE ANSWER:', 58, doc.y);
    doc.moveDown(0.2);
    const answerText = answer.timedOut
      ? '[No answer — timed out]'
      : answer.answerText || '[No answer provided]';
    doc.fill(DARK).fontSize(10).font('Helvetica').text(answerText, 58, doc.y, { width: pageWidth - 20 });
    doc.moveDown(0.5);

    // Evaluation
    if (answer.reasoning_summary) {
      doc.fill(GRAY).fontSize(9).font('Helvetica-Bold').text('EVALUATION:', 58, doc.y);
      doc.moveDown(0.2);
      doc.fill(DARK).fontSize(10).font('Helvetica').text(answer.reasoning_summary, 58, doc.y, { width: pageWidth - 20 });
      doc.moveDown(0.5);
    }

    if (answer.strengths.length > 0) {
      doc.fill(GREEN).fontSize(9).font('Helvetica-Bold').text('Strengths: ', 58, doc.y, { continued: true });
      doc.fill(DARK).font('Helvetica').text(answer.strengths.join(' • '), { width: pageWidth - 20 });
      doc.moveDown(0.3);
    }

    if (answer.weaknesses.length > 0) {
      doc.fill(ORANGE).fontSize(9).font('Helvetica-Bold').text('Weaknesses: ', 58, doc.y, { continued: true });
      doc.fill(DARK).font('Helvetica').text(answer.weaknesses.join(' • '), { width: pageWidth - 20 });
      doc.moveDown(0.3);
    }

    // Follow-ups
    for (let j = 0; j < answer.followUps.length; j++) {
      const fu = answer.followUps[j];
      if (doc.y > 680) doc.addPage();
      doc.fill(BRAND_COLOR).fontSize(9).font('Helvetica-Bold')
        .text(`↳ Follow-up ${j + 1}: ${fu.question}`, 68, doc.y, { width: pageWidth - 30 });
      doc.moveDown(0.2);
      const fuAnswer = fu.timedOut ? '[Timed out]' : fu.answer || '[No answer]';
      doc.fill(DARK).fontSize(9).font('Helvetica')
        .text(`   Answer: ${fuAnswer}`, 68, doc.y, { width: pageWidth - 30 });
      doc.fill(GRAY).fontSize(9).font('Helvetica-Oblique')
        .text(`   Score: ${fu.score}/10`, 68, doc.y);
      doc.moveDown(0.3);
    }

    doc.moveDown(1);
    doc.moveTo(50, doc.y).lineTo(50 + pageWidth, doc.y).stroke(LIGHT_GRAY);
    doc.moveDown(0.5);
  }

  // Footer
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    // The footer sits inside the bottom margin; drop the margin so pdfkit does not add a page.
    doc.page.margins.bottom = 0;
    doc.fill(GRAY).fontSize(8).font('Helvetica')
      .text(
        `Generated by Aria AI Interview Simulator • ${new Date().toLocaleDateString()}`,
        50,
        doc.page.height - 40,
        { align: 'center', width: pageWidth }
      );
  }

  doc.end();
}
