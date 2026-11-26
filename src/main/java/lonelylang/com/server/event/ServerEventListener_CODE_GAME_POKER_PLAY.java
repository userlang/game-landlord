package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.entity.Poker;
import lonelylang.com.poker.entity.Room;
import lonelylang.com.poker.enums.*;
import lonelylang.com.poker.entity.PokerRule;
import lonelylang.com.poker.helper.PokerHelper;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;
import lonelylang.com.server.common.JsonUtils;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

//出牌监听器
public class ServerEventListener_CODE_GAME_POKER_PLAY implements ServerEventListener{

    @Override
    public void call(ClientSide client, String data) {
        Room room = ServerContext.getRoomId(client.getRoomId());
        if(room==null){
        //房间为空返回
            return;
        }
        if(room.getCurrentSellClient()!=client.getId()){//如果单管应出牌的客户端不是当前客户端 那么顺序错误
            ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_POKER_PLAY_ORDER_ERROR,null);
            return;
        }

        //获取选中的扑克牌
        Map<String,Object> req1=JsonUtils.fromJson(data, Map.class);

        List<String>  outPoker =  (List<String>) req1.get("outPoker");

        int[] selectPokersIndexs = PokerHelper.getSelectPokersIndexs(outPoker, client.getPokers());
        if(!PokerHelper.checkPokersIndex(selectPokersIndexs,client.getPokers())){
            ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_POKER_PLAY_INVALID, null);
            return;
        }
        //根据索引获取扑克牌
        List<Poker> currentPokers = PokerHelper.getPokersByIndex(selectPokersIndexs,client.getPokers());

        //获取扑克牌牌型
        PokerRule currentPokerRule = PokerHelper.checkPokerType(currentPokers);

        if(currentPokerRule.getRuleType()== RuleType.ILLEGAL){
            ChannelUtils.pushToClient(client.getChannel(),ClientEventCode.CODE_GAME_POKER_PLAY_INVALID,null);
            return;
        }

        //如果上家出牌客户端不是当前客户端  并且上家出牌不等于空
        if(room.getLastSellClient()!=client.getId()&&room.getLastPokerRule()!=null){

           //获取上家出牌逻辑
              PokerRule lastPokerRule = room.getLastPokerRule();

              if((lastPokerRule.getRuleType()!=currentPokerRule.getRuleType()
                      ||lastPokerRule.getRulePokers().size()!=currentPokerRule.getRulePokers().size())
                      &&currentPokerRule.getRuleType()!=RuleType.BOMB
                      &&currentPokerRule.getRuleType()!=RuleType.KING_BOMB){
                  //出的牌不匹配
                  Map<String,Object> req=new HashMap<>();
                  req.put("playType", currentPokerRule.getRuleType());
                  req.put("playCount", currentPokerRule.getRulePokers().size());
                  req.put("preType", lastPokerRule.getRuleType());
                  req.put("preCount", lastPokerRule.getRulePokers().size());
                  ChannelUtils.pushToClient(client.getChannel(),ClientEventCode.CODE_GAME_POKER_PLAY_MISMATCH,req.toString());
                    return;
              }
              //如果上个客户端的分数大于等于当前客户端的分数
                if(lastPokerRule.getScore()>=currentPokerRule.getScore()){

                    ChannelUtils.pushToClient(client.getChannel(),ClientEventCode.CODE_GAME_POKER_PLAY_LESS,null);
                    return;
                }

        }
        client.addRound();//增加回合数

        //如果当前客户端组合是炸弹或者是王炸
        if(currentPokerRule.getRuleType()==RuleType.BOMB||currentPokerRule.getRuleType()==RuleType.KING_BOMB){
            room.increaseRate();//房间翻倍
        }
        //获取下一个客户端
          ClientSide next = client.getNext();

        //把当前客户端赋予房间上家客户端
        room.setLastSellClient(client.getId());
        //把当前客户端出牌组合赋予房间上家客户端出牌组合
        room.setLastPokerRule(currentPokerRule);
        //把当前出牌的客户端赋予下一个出牌的客户端id
        room.setCurrentSellClient(next.getId());

        //删除当前客户端出的牌
        client.getPokers().removeAll(currentPokers);
        // 广播给所有玩家：带上牌面、出牌者、剩余手数，
        // 否则其他客户端看不到任何人打了什么牌，也无法推进回合。
        Map<String ,Object> req=new HashMap<>();
        req.put("sellerId", client.getId());
        req.put("sellerNickname", client.getNickname());
        req.put("nextClientId", next.getId());
        req.put("nextNickName", next.getNickname());
        req.put("remain", client.getPokers().size());
        req.put("played", currentPokers);
        String playPayload = JsonUtils.toJson(req);
        //遍历所有客户端
        for (ClientSide client1 : room.getClientSideList()) {
            if (client1.getRole() == 1) {//如果当前是玩家
                //	打出去 展示 CODE_SHOW_POKERS("展示Poker"),
                ChannelUtils.pushToClient(client1.getChannel(), ClientEventCode.CODE_SHOW_POKERS, playPayload);
            }
        }
        //如果客户端扑克不等于空
//        if(client.getPokers()!=null){//还有牌
//            //重定向到下一个客户端
//            ServerEventListener.get(ServerEventCode.CODE_GAME_POKER_PLAY_REDIRECT).call(next, null);
//            return;
//        }else {
//           // 赢了
//             gameOver(client,room);
//        }

        if(0==client.getPokers().size()){
            gameOver(client,room);
        }

    }

    private void gameOver(ClientSide winner, Room room) {
        //获取赢家类型。 地主还是农民

       if(isSpring(winner,room)){//判断是否是春天
           room.increaseRate();//得分倍数*2
       }
       //设置本场得分
        setRoomClientScore(room,winner);
        Map<String,Object> req=new HashMap<>();
        req.put("\"winnerClient\"","\""+winner.getId()+"\"");


        room.setRoomStatus(RoomStatus.WAIT);
        for (ClientSide client : room.getClientSideList()) {
            //设置所有客户端 没准备
            client.setStatus(ClientStatus.NO_READY);
            req.put("\"current_score\"","\""+client.getScore()+"\"");
            req.put("\"current_nickname\"","\""+client.getNickname()+"\"");
            //通知 CODE_GAME_OVER("游戏结束"),
            ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_OVER, req.toString());
        }


    }

    /**
     * 设置本场得分
     * @param room
     * @param winner
     */
    private void setRoomClientScore(Room room, ClientSide winner) {

        int  landlordScore=room.getBaseScore()*2;//地主得分
        int peasantScore=room.getBaseScore();//农民工得分

        if(winner.getType()==1){//地主
            peasantScore=-peasantScore;
        }else {
            landlordScore=-landlordScore;
        }
        for (ClientSide item:room.getClientSideList()){
            if(item.getType()==1){
                item.setScore(landlordScore);
            }else{
                item.setScore(peasantScore);
            }
        }

    }

    private boolean isSpring(ClientSide winner, Room room) {
        boolean isSpring = true;//默认是春春天
        //如果是地主赢了
        for(ClientSide client: room.getClientSideList()){
           if(client.getType()==winner.getType()){
               continue;
           }
            if(winner.getType()==1&&winner.getRound()>0){//地主
                isSpring=  false;
            }
            if(winner.getType()==2&&winner.getRound()>1){//农民赢了
                isSpring= false;
            }
        }

        return isSpring;

    }

}
